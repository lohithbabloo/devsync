package devsync.identity;

import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Service
public class CentralSessions {
    private final JdbcTemplate db;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final JsonMapper json = new JsonMapper();
    private final String issuer;
    private final String basic;

    CentralSessions(JdbcTemplate db, ClientRegistrationRepository clients) {
        this.db = db;
        var client = clients.findByRegistrationId("authify");
        issuer = client.getProviderDetails().getIssuerUri();
        if (!issuer.startsWith("https://") && !issuer.startsWith("http://127.0.0.1:"))
            throw new IllegalArgumentException("HTTPS issuer required");
        basic = "Basic " + Base64.getEncoder().encodeToString(
                (client.getClientId()+":"+client.getClientSecret()).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    public enum Decision { ACTIVE, INACTIVE, UNAVAILABLE }
    record Binding(String subject, String sid, boolean fresh) {}

    // Row lock coalesces overdue checks across replicas. Never extend a deadline on an outage.
    @Transactional
    public Decision check(String session, boolean force) {
        var rows = db.query("""
            select subject,sid,verify_before>clock_timestamp() from session_binding
            where session_id=? and issuer=? and client_id='devsync' and absolute_deadline>clock_timestamp()
            for update
            """, (rs,n) -> new Binding(rs.getString(1),rs.getString(2),rs.getBoolean(3)),session,issuer);
        if (rows.isEmpty()) return Decision.INACTIVE;
        var binding = rows.get(0);
        if (!force && binding.fresh()) return Decision.ACTIVE;
        long start = System.currentTimeMillis();
        long deadline;
        try {
            var request = HttpRequest.newBuilder(URI.create(issuer+"/internal/v1/session-status"))
                    .header("Content-Type","application/json").header("Authorization",basic)
                    .timeout(Duration.ofSeconds(3))
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(
                            Map.of("subject",binding.subject(),"sid",binding.sid())))).build();
            var response = http.send(request,HttpResponse.BodyHandlers.ofString());
            if (response.statusCode()!=200) return Decision.UNAVAILABLE;
            var status = json.readTree(response.body());
            if (!status.path("active").isBoolean()) return Decision.UNAVAILABLE;
            if (!status.get("active").asBoolean()) return Decision.INACTIVE;
            deadline = Math.min(start+300_000,status.path("verifyBefore").asLong(0));
            if (deadline <= System.currentTimeMillis()) return Decision.UNAVAILABLE;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return Decision.UNAVAILABLE;
        } catch (Exception failure) {
            return Decision.UNAVAILABLE;
        }
        db.update("""
            update session_binding set verified_at=clock_timestamp(),verify_before=to_timestamp(?/1000.0)
            where session_id=?
            """,deadline,session);
        return Decision.ACTIVE;
    }

    @Transactional
    public void receive(String jti, String sid, String subject) {
        if (db.update("""
            insert into received_logout(issuer,client_id,jti) values (?,'devsync',?)
            on conflict do nothing
            """,issuer,jti)==0) return;
        db.update("""
            delete from spring_session where session_id in
            (select session_id from session_binding where issuer=? and client_id='devsync'
            and (?::text is null or sid=?) and (?::text is null or subject=?))
            """,issuer,sid,sid,subject,subject);
    }

    String sid(String session) {
        return db.queryForObject("select sid from session_binding where session_id=?",String.class,session);
    }
}
