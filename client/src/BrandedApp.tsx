import { coreEdition } from "@/lib/coreEdition";
import { lazy, Suspense } from "react";
import { Redirect, Route, Switch } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/hooks/use-auth";
import { ProtectedRoute } from "@/lib/protected-route";
import { queryClient } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import RouteLoadingFallback from "@/components/RouteLoadingFallback";
import PerformanceOptimizer from "@/lib/performance-optimizer";
import RouteScrollToTop from "@/components/RouteScrollToTop";

const NotFound = lazy(() => import("@/pages/not-found"));
const Home = lazy(() => import("@/pages/Home"));
const HomeBride = lazy(() => import("@/pages/HomeBride"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const SecretBlogPage = lazy(() => import("@/pages/SecretBlogPage"));
const SecretBlogPostPage = lazy(() => import("@/pages/SecretBlogPostPage"));
const MerchandisePage = lazy(() => import("@/pages/MerchandisePage"));
const Checkout = lazy(() => import("@/pages/Checkout"));
const TripHub = lazy(() => import("@/pages/TripHub"));
const SharedTrip = lazy(() => import("@/pages/SharedTrip"));
const SplittaBroPage = lazy(() => import("@/pages/SplittaBroPage"));
const SplittaBridePage = lazy(() => import("@/pages/SplittaBridePage"));
const DestinationsPage = lazy(() => import("@/pages/DestinationsPage"));
const DestinationDetailPage = lazy(() => import("@/pages/DestinationDetailPage"));
const ExperiencesPage = lazy(() => import("@/pages/ExperiencesPage"));
const ZapierWebhooksPage = lazy(() => import("@/pages/ZapierWebhooksPage"));
const AuthPage = lazy(() => import("@/pages/auth-page"));
const ForgotPasswordPage = lazy(() => import("@/pages/forgot-password-page"));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password-page"));
const AffiliateDisclosurePage = lazy(() => import("@/pages/AffiliateDisclosurePage"));
const TermsPage = lazy(() => import("@/pages/TermsPage"));
const PrivacyPolicyPage = lazy(() => import("@/pages/PrivacyPolicyPage"));
const RefundPolicyPage = lazy(() => import("@/pages/RefundPolicyPage"));

interface BrandedAppProps {
  selectedBrand: "byebro" | "byebride";
}

export function Router({ selectedBrand }: BrandedAppProps) {
  const HomePage = selectedBrand === "byebride" ? HomeBride : Home;
  const SplittaPage =
    selectedBrand === "byebride" ? SplittaBridePage : SplittaBroPage;

  return (
    <Switch>
      <Route path="/" component={HomePage} />
      <ProtectedRoute path="/dashboard" component={Dashboard} />
      <Route path="/trips/shared/:token" component={SharedTrip} />
      <ProtectedRoute path="/trips/:id" component={TripHub} />
      <Route path="/destinations" component={DestinationsPage} />
      <Route path="/destinations/:id" component={DestinationDetailPage} />
      <Route path="/experiences" component={ExperiencesPage} />
      <Route path="/secret-blog/:id" component={SecretBlogPostPage} />
      <Route path="/secret-blog" component={SecretBlogPage} />
      <Route path="/merchandise" component={coreEdition ? NotFound : MerchandisePage} />
      <Route path="/itinerary/:id">{() => <Redirect to="/checkout" />}</Route>
      <Route path="/itinerary">{() => <Redirect to="/checkout" />}</Route>
      <Route path="/checkout" component={Checkout} />
      <ProtectedRoute path="/splitta-bro" component={SplittaPage} />
      <ProtectedRoute path="/splitta-bride" component={SplittaPage} />
      {!coreEdition && <ProtectedRoute path="/zapier-webhooks" component={ZapierWebhooksPage} />}
      <Route path="/auth/forgot-password" component={ForgotPasswordPage} />
      <Route path="/auth/reset-password" component={ResetPasswordPage} />
      <Route path="/auth" component={AuthPage} />
      <Route path="/affiliate-disclosure" component={coreEdition ? NotFound : AffiliateDisclosurePage} />
      <Route path="/terms" component={TermsPage} />
      <Route path="/privacy" component={PrivacyPolicyPage} />
      <Route path="/refund-policy" component={RefundPolicyPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

export default function BrandedApp({ selectedBrand }: BrandedAppProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <PerformanceOptimizer />
          <RouteScrollToTop />
          <Suspense fallback={<RouteLoadingFallback />}>
            <Router selectedBrand={selectedBrand} />
          </Suspense>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
