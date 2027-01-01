package devsync.identity;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.List;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.*;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.csrf.*;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
class LoginSecurity {
    private final Bindings bindings;

    private final CentralSessions central;

    LoginSecurity(Bindings bindings, CentralSessions central) {
        this.bindings = bindings;
        this.central = central;
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, ClientRegistrationRepository clients) {
        var resolver = new DefaultOAuth2AuthorizationRequestResolver(clients, "/oauth2/authorization");
        resolver.setAuthorizationRequestCustomizer(OAuth2AuthorizationRequestCustomizers.withPkce());
        var users = new OidcUserService();
        users.setRetrieveUserInfo(request -> false);
        http.securityContext(c -> c.securityContextRepository(new RequestAttributeSecurityContextRepository()))
            .requestCache(c -> c.requestCache(new NullRequestCache()))
            .csrf(c -> c.csrfTokenRepository(new HttpSessionCsrfTokenRepository())
                    .ignoringRequestMatchers(LogoutApi.PATH))
            .exceptionHandling(e -> e
                .authenticationEntryPoint((r,s,x) -> RequestIds.error(s,401,"SESSION_EXPIRED"))
                .accessDeniedHandler((r,s,x) -> RequestIds.error(s,403,
                        x instanceof CsrfException ? "CSRF_INVALID" : "ACCESS_DENIED")))
            .authorizeHttpRequests(a -> a
                .requestMatchers("/oauth2/authorization/authify","/login/oauth2/code/authify",LogoutApi.PATH).permitAll()
                .requestMatchers("/api/v1/**").authenticated().anyRequest().denyAll())
            .oauth2Login(o -> o.authorizationEndpoint(a -> a.authorizationRequestResolver(resolver)
                        .authorizationRequestRepository(new LoginTransaction()))
                    .authorizedClientRepository(new DiscardTokens())
                    .userInfoEndpoint(u -> u.oidcUserService(users))
                    .successHandler(this::complete)
                    .failureHandler((r,s,x) -> loginFailed(r,s)))
            .logout(l -> l.logoutUrl("/api/v1/logout")
                    .logoutSuccessHandler((r,s,a) -> s.setStatus(204)))
            .addFilterBefore(new LocalPrincipal(), CsrfFilter.class);
        return http.build();
    }

    private void loginFailed(HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (String.valueOf(request.getHeader("Accept")).contains("text/html")) {
            response.setStatus(303);
            response.setHeader("Location","/?loginFailed=1");
            response.setHeader("Referrer-Policy","no-referrer");
        } else {
            RequestIds.error(response,401,"LOGIN_FAILED");
        }
    }

    private void complete(HttpServletRequest request, HttpServletResponse response, Authentication auth)
            throws IOException {
        // Spring has checked state, nonce, issuer, audience, signature and timestamps.
        if (!(auth.getPrincipal() instanceof OidcUser user)
                || !(user.getIdToken().getClaims().get("sid") instanceof String sid)
                || sid.isBlank() || sid.length() > 255 || user.getSubject() == null || user.getSubject().isBlank()) {
            request.getSession().invalidate();
            loginFailed(request,response);
            return;
        }
        // Spring Security's session fixation strategy rotates the ID before the success handler.
        var session = request.getSession();
        if (session.getId().equals(request.getRequestedSessionId())) request.changeSessionId();
        // Force the JDBC session ID update before inserting the referencing binding.
        session.setAttribute("loginComplete", Boolean.TRUE);
        try {
            var id = bindings.attach(session.getId(), user.getIssuer().toString(), user.getSubject(), "devsync", sid);
            if (!verified(session,response,true)) return;
            session.setAttribute("developer", id.toString());
        } catch (RuntimeException unavailable) {
            session.invalidate();
            RequestIds.error(response,503,"IDENTITY_UNAVAILABLE");
            return;
        }
        // Let Spring Session finish writing the rotated cookie before committing the redirect.
        response.setStatus(HttpServletResponse.SC_FOUND);
        response.setHeader("Location", (String) request.getAttribute("destination"));
    }

    private boolean verified(HttpSession session, HttpServletResponse res, boolean force) throws IOException {
        var decision = central.check(session.getId(),force);
        if (decision == CentralSessions.Decision.ACTIVE) return true;
        if (decision == CentralSessions.Decision.INACTIVE) {
            session.invalidate();
            RequestIds.error(res,401,"SESSION_REVOKED");
        } else {
            if (session.getAttribute("developer")==null) session.invalidate();
            res.setHeader("Retry-After","5");
            RequestIds.error(res,503,"IDENTITY_UNAVAILABLE");
        }
        return false;
    }

    private class LocalPrincipal extends OncePerRequestFilter {
        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                throws IOException, ServletException {
            String path = req.getServletPath();
            if (LogoutApi.PATH.equals(path)) {
                chain.doFilter(req,res);
                return;
            }
            HttpSession session = req.getSession(false);
            if (session != null && session.getAttribute("developer") instanceof String developer) {
                var id = bindings.active(session.getId());
                if (id == null || !id.toString().equals(developer)) {
                    session.invalidate();
                } else {
                    if (!path.equals("/api/v1/logout") && !path.equals("/api/v1/csrf")
                            && !verified(session,res,!"GET".equals(req.getMethod()))) return;
                    // A repeated login click must not rotate an already bound session underneath its FK.
                    if ("GET".equals(req.getMethod()) && "/oauth2/authorization/authify".equals(req.getServletPath())) {
                        res.setStatus(HttpServletResponse.SC_FOUND);
                        res.setHeader("Location", LoginTransaction.destination(req.getParameter("returnTo")));
                        return;
                    }
                    SecurityContextHolder.getContext().setAuthentication(
                            UsernamePasswordAuthenticationToken.authenticated(developer, null, List.of()));
                }
            }
            chain.doFilter(req,res);
        }
    }

    // Never write an authorized client to the session or a shared token cache.
    private static class DiscardTokens implements OAuth2AuthorizedClientRepository {
        public <T extends OAuth2AuthorizedClient> T loadAuthorizedClient(String id, Authentication a,
                HttpServletRequest r) { return null; }
        public void saveAuthorizedClient(OAuth2AuthorizedClient c, Authentication a, HttpServletRequest r,
                HttpServletResponse s) {}
        public void removeAuthorizedClient(String id, Authentication a, HttpServletRequest r, HttpServletResponse s) {}
    }
}
