import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { Shell } from '@/components/shell';
import { JudgeTour } from '@/components/judge-tour';
import HomePage from '@/pages/home';
import TablesPage from '@/pages/tables';
import TableDetailPage from '@/pages/table-detail';
import VirtualSeatsPage from '@/pages/virtual-seats';
import AuthPage from '@/pages/auth';
import HostPage from '@/pages/host';
import MasjidAdminPage from '@/pages/masjid-admin';
import MasjidCalendarPage from '@/pages/masjid-calendar';
import AdminPage from '@/pages/admin';
import PledgePage from '@/pages/pledge';
import AdminPaymentsPage from '@/pages/admin-payments';
import SettingsPage from '@/pages/settings';
import TestCheckoutPage from '@/pages/test-checkout';
import DoorPage from '@/pages/door';
import CheckInPage from '@/pages/check-in';
import AfterRamadanPage from '@/pages/after-ramadan';
import { DeleteAccountPage, PrivacyPage, SupportPage, TermsPage } from '@/pages/legal';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

function Router() {
  const [loc] = useLocation();
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <Shell>
    <RoutedErrorBoundary>
      {/* Each page enters with a short rise (still under reduced motion). */}
      <div key={loc} className="page-enter">
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/tables" component={TablesPage} />
        <Route path="/tables/:id" component={TableDetailPage} />
        <Route path="/virtual-seats" component={VirtualSeatsPage} />
        <Route path="/auth" component={AuthPage} />
        <Route path="/host" component={HostPage} />
        <Route path="/door" component={DoorPage} />
        <Route path="/check-in/:code" component={CheckInPage} />
        <Route path="/masjid-admin" component={MasjidAdminPage} />
        <Route path="/masjids/:id" component={MasjidCalendarPage} />
        <Route path="/admin" component={AdminPage} />
        <Route path="/admin/payments">{() => <AdminPaymentsPage />}</Route>
        <Route path="/settings" component={SettingsPage} />
        <Route path="/pledges/:id" component={PledgePage} />
        <Route path="/checkout/test/:id" component={TestCheckoutPage} />
        <Route path="/after-ramadan" component={AfterRamadanPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/support" component={SupportPage} />
        <Route path="/delete-account" component={DeleteAccountPage} />
        <Route component={NotFound} />
      </Switch>
      </div>
    </RoutedErrorBoundary>
    </Shell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
          <JudgeTour />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
