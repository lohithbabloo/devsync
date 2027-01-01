package devsync.identity;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.util.UriComponentsBuilder;

@RestController
class LogoutApi {
    static final String PATH = "/logout/connect/back-channel/authify";
    private static final String EVENT = "http://schemas.openid.net/event/backchannel-logout";
    private final CentralSessions sessions;
    private final NimbusJwtDecoder decoder;
    private final String issuer;
    private final String home;

    LogoutApi(CentralSessions sessions, ClientRegistrationRepository clients) {
        this.sessions = sessions;
        var client = clients.findByRegistrationId("authify");
        issuer = client.getProviderDetails().getIssuerUri();
        home = client.getRedirectUri().replace("/login/oauth2/code/authify","/");
        decoder = NimbusJwtDecoder.withJwkSetUri(client.getProviderDetails().getJwkSetUri()).validateType(false).build();
        // The general JWT validator expects typ=JWT. Logout events require their own explicit type.
        decoder.setJwtValidator(new org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator<>(
                new JwtIssuerValidator(issuer), new JwtTimestampValidator()));
    }

    @PostMapping("/api/v1/logout/sso")
    Map<String,String> signOut(HttpServletRequest request) {
        var session = request.getSession(false);
        String target = UriComponentsBuilder.fromUriString(issuer+"/connect/logout")
                .queryParam("client_id","devsync").queryParam("post_logout_redirect_uri",home)
                .queryParam("logout_hint",sessions.sid(session.getId())).build().encode().toUriString();
        session.invalidate();
        return Map.of("confirmationUrl",target);
    }

    @PostMapping(value=PATH,consumes="application/x-www-form-urlencoded")
    ResponseEntity<Void> receive(@RequestParam(name="logout_token",defaultValue="") String raw) {
        if (raw.isEmpty() || raw.length()>16384) return ResponseEntity.badRequest().build();
        String sid, subject, jti;
        try {
            var jwt = decoder.decode(raw);
            Instant now = Instant.now();
            sid = (String)jwt.getClaims().get("sid");
            subject = (String)jwt.getClaims().get("sub");
            jti = jwt.getId();
            if (!"logout+jwt".equals(String.valueOf(jwt.getHeaders().get("typ")))
                    || !jwt.getAudience().equals(List.of("devsync"))
                    || jti==null || jti.isBlank() || jwt.hasClaim("nonce")
                    || (sid==null && subject==null) || (sid!=null && sid.isBlank())
                    || (subject!=null && subject.isBlank())
                    || jwt.getIssuedAt()==null || jwt.getIssuedAt().isBefore(now.minusSeconds(180))
                    || jwt.getIssuedAt().isAfter(now.plusSeconds(30))
                    || jwt.getExpiresAt()==null || !jwt.getExpiresAt().isAfter(now)
                    || !(jwt.getClaims().get("events") instanceof Map<?,?> events)
                    || !(events.get(EVENT) instanceof Map<?,?>)) return ResponseEntity.badRequest().build();
        } catch (RuntimeException invalid) {
            return ResponseEntity.badRequest().build();
        }
        sessions.receive(jti,sid,subject);
        return ResponseEntity.ok().build();
    }
}
