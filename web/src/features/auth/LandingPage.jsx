import Button from "../../common/Button";
import { beginLogin } from "../../app/authNavigation";

function LandingPage() {
  function handleGetStarted() {
    beginLogin({ force: true });
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-8 text-slate-100">
      <h1 className="mb-3 text-3xl font-semibold tracking-tight">
        Welcome to DevSync
      </h1>
      <p className="mb-6 max-w-md text-center text-sm text-slate-400">
        DevSync helps you visualise repository commits and analytics.
      </p>
      <Button variant="primary" onClick={handleGetStarted}>
        Get started
      </Button>
    </main>
  );
}

export default LandingPage;
