package devsync.onboarding;

import java.security.Principal;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.slf4j.MDC;

@RestController
@RequestMapping("/api/v1")
class ProfileApi {
    private final JdbcTemplate db;

    ProfileApi(JdbcTemplate db) { this.db = db; }

    record Profile(UUID id, String displayName, boolean onboardingComplete) {}
    record Input(String displayName) {}

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<?> malformed() {
        return invalid("INVALID_REQUEST");
    }

    private ResponseEntity<?> invalid(String code) {
        return ResponseEntity.badRequest().body(java.util.Map.of("code",code,"requestId",MDC.get("requestId")));
    }

    @GetMapping("/csrf")
    CsrfToken csrf(CsrfToken token) { return token; }

    @GetMapping("/user/me")
    Profile read(Principal principal) {
        return db.queryForObject("select id,display_name,onboarding_complete from developer where id=?",
                (rs, n) -> new Profile(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3)),
                UUID.fromString(principal.getName()));
    }

    @PostMapping("/user")
    ResponseEntity<?> save(Principal principal, @RequestBody Input input) {
        String name = input.displayName() == null ? "" : input.displayName().strip();
        if (name.isBlank() || name.codePointCount(0,name.length()) > 80 || name.chars().anyMatch(Character::isISOControl)) {
            return invalid("INVALID_DISPLAY_NAME");
        }
        return ResponseEntity.ok(db.queryForObject("""
                update developer set display_name=?, onboarding_complete=true where id=?
                returning id,display_name,onboarding_complete
                """, (rs, n) -> new Profile(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3)),
                name, UUID.fromString(principal.getName())));
    }
}
