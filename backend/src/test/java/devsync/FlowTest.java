package devsync;

import static org.junit.jupiter.api.Assertions.*;
import java.net.*;
import java.net.http.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.security.MessageDigest;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.*;
import com.sun.net.httpserver.HttpServer;
import devsync.identity.Bindings;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.json.JsonMapper;

@EnabledIfEnvironmentVariable(named="DEVSYNC_TEST_URL",matches="jdbc:postgresql://.+")
class FlowTest {
    final JsonMapper json = new JsonMapper();
    final HttpClient http = HttpClient.newHttpClient();
    final AtomicInteger exchanges = new AtomicInteger();
    final AtomicInteger probes = new AtomicInteger();
    volatile boolean offline, inactive;
    volatile long validityMs = 300000;
    RSAKey key;
    final String url = System.getenv("DEVSYNC_TEST_URL");
    final String username = System.getenv("DEVSYNC_TEST_USER");
    final String password = Objects.toString(System.getenv("DEVSYNC_TEST_PASSWORD"),"");
    final String schema = "bff_" + UUID.randomUUID().toString().replace("-","");
    volatile String issuer, challenge, nonce, mode;
    String cookie;
    int port;

    ConfigurableApplicationContext replica() {
        return new SpringApplicationBuilder(Backend.class).run(
            "--server.address=127.0.0.1","--server.port=0",
            "--DEVSYNC_JDBC_URL=" + url, "--DEVSYNC_DB_USER=" + username, "--DEVSYNC_DB_PASSWORD=" + password,
            "--spring.datasource.hikari.schema=" + schema, "--spring.datasource.hikari.maximum-pool-size=3",
            "--spring.flyway.default-schema=" + schema,
            "--AUTHIFY_ISSUER=" + issuer, "--DEVSYNC_ORIGIN=https://devsync.example.test",
            "--DEVSYNC_CLIENT_SECRET=test-only");
    }

    HttpServer mockIssuer() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        issuer = "http://127.0.0.1:" + server.getAddress().getPort();
        key = new RSAKeyGenerator(2048).keyID("fixture").generate();
        var other = new RSAKeyGenerator(2048).keyID("fixture").generate();
        server.createContext("/", exchange -> {
            try {
                String response = switch(exchange.getRequestURI().getPath()) {
                    case "/.well-known/openid-configuration" -> json.writeValueAsString(Map.of(
                        "issuer",issuer,"authorization_endpoint",issuer+"/authorize","token_endpoint",issuer+"/token",
                        "jwks_uri",issuer+"/jwks","subject_types_supported",List.of("public"),
                        "id_token_signing_alg_values_supported",List.of("RS256"),"response_types_supported",List.of("code")));
                    case "/jwks" -> new JWKSet(key.toPublicJWK()).toString();
                    case "/internal/v1/session-status" -> {
                        probes.incrementAndGet();
                        if (offline || !exchange.getRequestHeaders().getFirst("Authorization").equals(
                                "Basic "+Base64.getEncoder().encodeToString("devsync:test-only".getBytes())))
                            throw new IllegalStateException();
                        yield json.writeValueAsString(Map.of("active",!inactive,
                                "verifyBefore",System.currentTimeMillis()+validityMs));
                    }
                    case "/token" -> {
                        exchanges.incrementAndGet();
                        var params = UriComponentsBuilder.fromUriString("http://mock/?" +
                                new String(exchange.getRequestBody().readAllBytes())).build().getQueryParams();
                        var verifier = params.getFirst("code_verifier");
                        var actual = Base64.getUrlEncoder().withoutPadding().encodeToString(
                                MessageDigest.getInstance("SHA-256").digest(verifier.getBytes()));
                        if (!challenge.equals(actual) || !exchange.getRequestHeaders().getFirst("Authorization")
                                .equals("Basic " + Base64.getEncoder().encodeToString("devsync:test-only".getBytes()))) {
                            throw new IllegalArgumentException();
                        }
                        var now = Instant.now();
                        var claims = new JWTClaimsSet.Builder().issuer(mode.equals("issuer") ? issuer+"/wrong" : issuer)
                            .audience(mode.equals("audience") ? "other" : "devsync").subject("42")
                            .issueTime(Date.from(now.minusSeconds(180)))
                            .expirationTime(Date.from(now.plusSeconds(mode.equals("expired") ? -120 : 2)))
                            .claim("nonce",mode.equals("nonce") ? "wrong" : nonce);
                        if (!mode.equals("sid")) claims.claim("sid","provider-session");
                        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("fixture").build(),claims.build());
                        jwt.sign(new RSASSASigner(mode.equals("signature") ? other : key));
                        yield json.writeValueAsString(Map.of("id_token",jwt.serialize(),"access_token","discard-me",
                                "token_type","Bearer","expires_in",1));
                    }
                    default -> throw new IllegalArgumentException();
                };
                var bytes = response.getBytes();
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(200,bytes.length);
                exchange.getResponseBody().write(bytes);
            } catch (Exception failure) {
                exchange.sendResponseHeaders(400,-1);
            } finally { exchange.close(); }
        });
        server.start();
        return server;
    }

    HttpResponse<String> send(String path, String data, String csrf) throws Exception {
        var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).header("X-Request-ID","fixture-12");
        if (cookie != null) req.header("Cookie",cookie);
        if (csrf != null) req.header("X-CSRF-TOKEN",csrf);
        if (data != null) req.header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(data));
        var result = http.send(req.build(),HttpResponse.BodyHandlers.ofString());
        assertEquals("fixture-12",result.headers().firstValue("X-Request-ID").orElse(""));
        for (var header : result.headers().allValues("Set-Cookie")) {
            assertTrue(header.startsWith("__Host-DEVSYNC=") && header.contains("HttpOnly") && header.contains("Secure")
                    && header.contains("SameSite=Lax") && header.contains("Path=/") && !header.contains("Domain="));
            cookie = header.split(";")[0];
        }
        return result;
    }

    void login(String scenario) throws Exception {
        mode = scenario;
        var start = send("/oauth2/authorization/authify?returnTo=%2Frepo%2Fcommits%3Fx%3D1%23files",null,null);
        assertEquals(302,start.statusCode());
        var params = UriComponentsBuilder.fromUriString(start.headers().firstValue("Location").orElseThrow())
                .build().getQueryParams();
        assertEquals("S256",params.getFirst("code_challenge_method"));
        challenge = params.getFirst("code_challenge");
        nonce = params.getFirst("nonce");
        assertNotNull(nonce);
        String before = cookie;
        var callback = send("/login/oauth2/code/authify?code=fixture&state=" +
                (scenario.equals("state") ? "wrong" : params.getFirst("state")), null,null);
        if (!scenario.equals("valid")) {
            assertEquals(401,callback.statusCode(),scenario);
            return;
        }
        assertEquals(302,callback.statusCode());
        assertTrue(callback.headers().firstValue("Location").orElseThrow().endsWith("/repo/commits?x=1#files"));
        assertTrue(callback.headers().allValues("Set-Cookie").size() > 0, "missing rotated cookie");
        assertFalse(Objects.equals(before,cookie), "session did not rotate");
    }

    String csrf() throws Exception {
        return json.readTree(send("/api/v1/csrf",null,null).body()).get("token").asString();
    }

    int deliver(String event, String sid, int age) throws Exception {
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("fixture")
                .type(new JOSEObjectType("logout+jwt")).build(),
                new JWTClaimsSet.Builder().issuer(issuer).audience("devsync").subject("42")
                        .claim("sid",sid).jwtID(event).issueTime(Date.from(Instant.now().minusSeconds(age)))
                        .expirationTime(Date.from(Instant.now().plusSeconds(120)))
                        .claim("events",Map.of("http://schemas.openid.net/event/backchannel-logout",Map.of())).build());
        jwt.sign(new RSASSASigner(key));
        var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/logout/connect/back-channel/authify"))
                .header("Content-Type","application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString("logout_token="+jwt.serialize())).build();
        return http.send(req,HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    @Test
    void loginOnboardingAndLogoutAcrossReplicas() throws Exception {
        var source = new DriverManagerDataSource(url,username,password);
        var db = new JdbcTemplate(source);
        db.execute("create schema " + schema);
        var mock = mockIssuer();
        try (var a = replica(); var b = replica()) {
            source.setSchema(schema);
            port = a.getEnvironment().getProperty("local.server.port",Integer.class);
            int second = b.getEnvironment().getProperty("local.server.port",Integer.class);
            var registry = b.getBean(Bindings.class);
            String me = "/api/v1/user/me";
            assertEquals(401,send(me,null,null).statusCode());
            for (var invalid : List.of("state","issuer","nonce","signature","expired","audience","sid")) {
                login(invalid);
                assertEquals(401,send(me,null,null).statusCode());
            }
            assertEquals(0,db.queryForObject("select count(*) from developer",Integer.class));
            inactive = true;
            login("delayed");
            assertEquals(401,send(me,null,null).statusCode());
            inactive = false;
            login("valid");
            var profile = json.readTree(send(me,null,null).body());
            assertFalse(profile.get("onboardingComplete").asBoolean());
            String id = profile.get("id").asString();
            assertEquals(1,registry.sessions(issuer,"devsync","provider-session","42").size());
            var repeat = send("/oauth2/authorization/authify?returnTo=%2Frepo%2Fcommits",null,null);
            assertEquals("/repo/commits",repeat.headers().firstValue("Location").orElseThrow());
            assertTrue(registry.sessions(issuer,"other","provider-session","42").isEmpty());
            assertEquals(0,db.queryForObject("""
                select count(*) from spring_session_attributes where
                encode(attribute_bytes,'escape') like '%discard-me%' or encode(attribute_bytes,'escape') like '%OidcIdToken%'
                """,Integer.class));
            int count = exchanges.get();
            String token = csrf();
            String input = "{\"displayName\":\"  Mira  \"}";
            assertEquals(403,send("/api/v1/user",input,null).statusCode());
            assertEquals(400,send("/api/v1/user","{}",token).statusCode());
            assertEquals(400,send("/api/v1/user","{",token).statusCode());
            var saved = send("/api/v1/user",input,token);
            assertEquals(200,saved.statusCode());
            assertEquals("Mira",json.readTree(saved.body()).get("displayName").asString());
            port = second;
            Thread.sleep(2200);
            assertEquals(saved.body(),send(me,null,null).body());
            assertEquals(count,exchanges.get());
            offline = true;
            assertEquals(200,send(me,null,null).statusCode());
            assertEquals(503,send("/api/v1/user",input,token).statusCode());
            db.update("update session_binding set verify_before=now()");
            assertEquals(503,send(me,null,null).statusCode());
            offline = false;
            int before = probes.get();
            validityMs = 1000;
            var reads = new ArrayList<CompletableFuture<HttpResponse<Void>>>();
            for (int replica : List.of(port,a.getEnvironment().getProperty("local.server.port",Integer.class))) {
                var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+replica+me))
                        .header("Cookie",cookie).build();
                reads.add(http.sendAsync(req,HttpResponse.BodyHandlers.discarding()));
            }
            for (var read : reads) assertEquals(200,read.join().statusCode());
            assertEquals(before+1,probes.get());
            offline = true;
            long deadline = db.queryForObject(
                    "select (extract(epoch from verify_before)*1000)::bigint from session_binding",Long.class);
            long lastSuccess = 0;
            int result;
            do {
                long start = System.currentTimeMillis();
                result = send(me,null,null).statusCode();
                if (result == 200) {
                    lastSuccess = start;
                    Thread.sleep(75);
                }
            } while (result == 200 && System.currentTimeMillis() < deadline+2000);
            assertEquals(503,result);
            assertTrue(lastSuccess > 0 && lastSuccess <= deadline);
            System.out.println("Last accepted read started " + (deadline-lastSuccess) + " ms before test deadline");
            offline = false;
            validityMs = 300000;
            assertEquals(400,deliver("stale","provider-session",600));
            assertEquals(200,deliver("other","other-session",0));
            assertEquals(200,send(me,null,null).statusCode());
            assertEquals(403,send("/api/v1/logout","",null).statusCode());
            String previous = cookie;
            assertEquals(204,send("/api/v1/logout","",token).statusCode());
            assertEquals("__Host-DEVSYNC=",cookie);
            cookie = previous;
            port = a.getEnvironment().getProperty("local.server.port",Integer.class);
            assertEquals(401,send(me,null,null).statusCode());
            assertTrue(registry.sessions(issuer,"devsync","provider-session","42").isEmpty());
            login("valid");
            assertEquals(403,send("/api/v1/user",input,token).statusCode());
            assertEquals(id,json.readTree(send(me,null,null).body()).get("id").asString());
            port = second;
            assertEquals(200,deliver("logout","provider-session",0));
            port = a.getEnvironment().getProperty("local.server.port",Integer.class);
            assertEquals(401,send(me,null,null).statusCode());
            login("valid");
            assertEquals(200,deliver("logout","provider-session",0));
            assertEquals(200,send(me,null,null).statusCode());
            inactive = true;
            db.update("update session_binding set verify_before=now()");
            assertEquals(401,send(me,null,null).statusCode());
            inactive = false;
            login("valid");
            var logout = send("/api/v1/logout/sso","",csrf());
            assertEquals(200,logout.statusCode());
            assertTrue(logout.body().contains("/connect/logout?client_id=devsync"));
            assertEquals(401,send(me,null,null).statusCode());
            login("valid");
            db.update("update session_binding set absolute_deadline=now()-interval '1 minute'");
            assertEquals(401,send(me,null,null).statusCode());
            assertEquals(0,db.queryForObject("select count(*) from session_binding",Integer.class));
            login("valid");
            db.update("update spring_session set expiry_time=1, last_access_time=1");
            assertEquals(401,send(me,null,null).statusCode());
            db.update("delete from spring_session where expiry_time=1");
            assertTrue(registry.sessions(issuer,"devsync","provider-session","42").isEmpty());
            var futures = new ArrayList<CompletableFuture<UUID>>();
            for (int i=0;i<4;i++) {
                String session = UUID.randomUUID().toString();
                db.update("insert into spring_session values(?,?,0,0,3600,?,null)",session,session,Long.MAX_VALUE);
                futures.add(CompletableFuture.supplyAsync(() -> registry.attach(session,issuer,"new","devsync",session)));
            }
            assertEquals(1,futures.stream().map(CompletableFuture::join).distinct().count());
        } finally {
            mock.stop(0);
            source.setSchema(null);
            db.execute("drop schema " + schema + " cascade");
        }
    }
}
