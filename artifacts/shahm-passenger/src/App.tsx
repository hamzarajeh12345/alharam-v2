import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AccessGuard } from '@/components/access-guard';
import Home from '@/pages/home';
import Admin from '@/pages/admin';
import Accountant from '@/pages/accountant';
import Captain from '@/pages/captain';
import NotFound from '@/pages/not-found';
import RoleLogin from '@/pages/role-login';
import { Route, Switch, Router as WouterRouter } from 'wouter';

const queryClient = new QueryClient();

function Router() {
  return <ErrorBoundary resetKey={window.location.pathname}><Switch>
    <Route path="/" component={Home} />
    <Route path="/captain/login">{() => <RoleLogin role="captain" />}</Route>
    <Route path="/accountant/login">{() => <RoleLogin role="accountant" />}</Route>
    <Route path="/admin/login">{() => <RoleLogin role="admin" />}</Route>
    <Route path="/admin">{() => <AccessGuard role="admin"><Admin /></AccessGuard>}</Route>
    <Route path="/accountant">{() => <AccessGuard role="accountant"><Accountant /></AccessGuard>}</Route>
    <Route path="/captain">{() => <AccessGuard role="captain"><Captain /></AccessGuard>}</Route>
    <Route component={NotFound} />
  </Switch></ErrorBoundary>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;