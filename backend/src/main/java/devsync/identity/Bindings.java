package devsync.identity;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Bindings {
    private final JdbcTemplate db;
    private final Duration lifetime;

    public Bindings(JdbcTemplate db, @Value("${devsync.absolute-lifetime}") Duration lifetime) {
        this.db = db;
        this.lifetime = lifetime;
    }

    @Transactional
    public UUID attach(String session, String issuer, String subject, String client, String sid) {
        UUID id = db.queryForObject("""
            insert into developer(issuer,subject) values (?,?)
            on conflict (issuer,subject) do update set subject=excluded.subject returning id
            """, UUID.class, issuer, subject);
        db.update("""
            insert into session_binding(session_id,developer_id,issuer,subject,client_id,sid,absolute_deadline)
            values (?,?,?,?,?,?,now() + ? * interval '1 second')
            """, session, id, issuer, subject, client, sid, lifetime.toSeconds());
        return id;
    }

    public UUID active(String session) {
        return db.query("""
            select developer_id from session_binding where session_id=? and absolute_deadline>now()
            """, (rs, n) -> rs.getObject(1, UUID.class), session).stream().findFirst().orElse(null);
    }

    // Database-backed lookup for Stage 3. Call only after verifying a logout event.
    public List<String> sessions(String issuer, String client, String sid, String subject) {
        return db.queryForList("""
            select session_id from session_binding join spring_session using(session_id)
            where issuer=? and client_id=? and sid=? and subject=? and absolute_deadline>now()
            and expiry_time>?
            """, String.class, issuer, client, sid, subject, System.currentTimeMillis());
    }
}
