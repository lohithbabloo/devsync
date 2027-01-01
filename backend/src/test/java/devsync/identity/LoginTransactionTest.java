package devsync.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import org.junit.jupiter.api.Test;

class LoginTransactionTest {
    @Test
    void preservesLocalPlaceWithoutAllowingAnExternalDestination() {
        String path = "/team.api/commits/123abcd?branch=a%2Fb#file-1";
        assertEquals(path, LoginTransaction.destination(path));
        for (String invalid : new String[]{null, "https://evil.invalid", "//evil.invalid", "/../commits",
                "/%2fevil.invalid", "/repo/commits?x=%0a", "/oauth2/authorization/authify", "/\\evil.invalid"}) {
            assertEquals("/", LoginTransaction.destination(invalid));
        }
    }
}
