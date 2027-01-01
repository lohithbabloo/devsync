package devsync.identity;

import jakarta.servlet.http.*;
import java.net.URI;
import org.springframework.security.oauth2.client.web.*;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;

final class LoginTransaction implements AuthorizationRequestRepository<OAuth2AuthorizationRequest> {
    private final HttpSessionOAuth2AuthorizationRequestRepository delegate =
            new HttpSessionOAuth2AuthorizationRequestRepository();

    static String destination(String value) {
        if (value == null || value.length() > 2048 || !value.matches("[!-~]+") || value.contains("\\")
                || value.matches("(?i).*%(0[0-9a-f]|1[0-9a-f]|7f).*")) return "/";
        try {
            URI uri = URI.create(value);
            if (uri.isAbsolute() || uri.getRawAuthority() != null || !value.startsWith("/")
                    || value.startsWith("//") || !uri.getRawPath().matches("/(?:[A-Za-z0-9_.-]+/commits(?:/[a-fA-F0-9]{7,64})?/?)?")
                    || uri.getRawPath().startsWith("/../") || uri.getRawPath().startsWith("/./")) return "/";
            return value;
        } catch (IllegalArgumentException invalid) {
            return "/";
        }
    }

    public OAuth2AuthorizationRequest loadAuthorizationRequest(HttpServletRequest r) {
        return delegate.loadAuthorizationRequest(r);
    }

    public void saveAuthorizationRequest(OAuth2AuthorizationRequest auth, HttpServletRequest r, HttpServletResponse s) {
        delegate.saveAuthorizationRequest(auth == null ? null : OAuth2AuthorizationRequest.from(auth)
                .attributes(a -> a.put("destination", destination(r.getParameter("returnTo")))).build(), r, s);
    }

    public OAuth2AuthorizationRequest removeAuthorizationRequest(HttpServletRequest r, HttpServletResponse s) {
        var saved = delegate.removeAuthorizationRequest(r, s);
        if (saved != null) r.setAttribute("destination", saved.getAttribute("destination"));
        return saved;
    }
}
