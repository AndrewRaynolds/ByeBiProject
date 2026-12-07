import { coreEdition } from "@/lib/coreEdition";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Trip, type MerchandiseOrderItem } from "@shared/schema";
import type { ProductAnalyticsSummary } from "@shared/analyticsSchemas";
import {
  countCompletedTripOrganizationItems,
  type TripOrganizationOverviewResponse,
} from "@shared/tripOrganizationSchemas";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { AlertTriangle, BarChart3, Calendar, Map, GlassWater, ListChecks, MousePointerClick, PlaneTakeoff, RefreshCw, RotateCcw, Search, Shirt, Trash2, Truck, User, Users } from "lucide-react";
import { format } from "date-fns";
import { useTranslation } from "@/contexts/LanguageContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type MerchandiseOrderSummary = {
  id: string;
  brand: "byebro" | "byebride";
  paymentStatus: string;
  fulfillmentStatus: string;
  amountTotal: number;
  currency: string;
  shippingCountry: string;
  shippingMethod: string;
  shippingAmount: number;
  items: MerchandiseOrderItem[];
  createdAt: string;
  updatedAt?: string;
  userId?: string | null;
  customerEmail?: string | null;
  printfulOrderId?: string | null;
  printfulStatus?: string | null;
  failureCode?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  shippingCarrier?: string | null;
  shippedAt?: string | null;
  notifications?: Array<{
    type: string;
    status: string;
    attempts: number;
    updatedAt: string;
  }>;
};

export default function Dashboard() {
  const { user, isAuthenticated } = useAuth();
  const [location, setLocation] = useLocation();
  const { t } = useTranslation();
  const { toast } = useToast();
  const [adminOrderFilter, setAdminOrderFilter] = useState<"all" | "attention" | "active" | "completed">("all");
  const [adminOrderSearch, setAdminOrderSearch] = useState("");
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30>(30);

  // Redirect if not authenticated
  useEffect(() => {
    if (!isAuthenticated) {
      setLocation("/");
    }
  }, [isAuthenticated, setLocation]);

  // Fetch user trips
  const { data: trips, isLoading, error } = useQuery<Trip[]>({
    queryKey: [`/api/trips/user/${user?.id}`],
    enabled: !!user?.id,
  });
  const {
    data: tripOrganizationOverview,
    isLoading: isLoadingTripOrganization,
    error: tripOrganizationError,
  } = useQuery<TripOrganizationOverviewResponse>({
    queryKey: ["/api/trips/organization-statuses"],
    enabled: !!user?.id,
  });

  const deleteTrip = useMutation({
    mutationFn: async (tripId: number) => {
      await apiRequest("DELETE", `/api/trips/${tripId}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [`/api/trips/user/${user?.id}`] });
      toast({
        title: t('dashboard.deleteSuccess'),
        description: t('dashboard.deleteSuccessDesc'),
      });
    },
    onError: () => {
      toast({
        title: t('dashboard.deleteError'),
        description: t('dashboard.deleteErrorDesc'),
        variant: "destructive",
      });
    },
  });

  const { data: merchandiseOrders, isLoading: isLoadingMerchandise } =
    useQuery<MerchandiseOrderSummary[]>({
      queryKey: ["/api/merchandise/orders"],
      enabled: !!user?.id,
      refetchInterval: 60_000,
    });

  const { data: productAnalytics, isLoading: isLoadingProductAnalytics } =
    useQuery<ProductAnalyticsSummary>({
      queryKey: [`/api/admin/product-analytics-summary?days=${analyticsDays}`],
      enabled: !coreEdition && Boolean(user?.isAdmin),
    });

  const {
    data: adminMerchandiseOrders,
    isLoading: isLoadingAdminMerchandise,
    isFetching: isFetchingAdminMerchandise,
    refetch: refetchAdminMerchandise,
  } =
    useQuery<MerchandiseOrderSummary[]>({
      queryKey: ["/api/admin/merchandise/orders"],
      enabled: !coreEdition && Boolean(user?.isAdmin),
      refetchInterval: 60_000,
    });

  const retryMerchandiseOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const response = await apiRequest(
        "POST",
        `/api/admin/merchandise/orders/${orderId}/retry`,
      );
      return response.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/admin/merchandise/orders"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/merchandise/orders"] }),
      ]);
      toast({
        title: t('dashboard.retrySuccess'),
        description: t('dashboard.retrySuccessDesc'),
      });
    },
    onError: () => {
      toast({
        title: t('dashboard.retryError'),
        description: t('dashboard.retryErrorDesc'),
        variant: "destructive",
      });
    },
  });

  const refundMerchandiseOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const response = await apiRequest(
        "POST",
        `/api/admin/merchandise/orders/${orderId}/refund`,
      );
      return response.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/admin/merchandise/orders"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/merchandise/orders"] }),
      ]);
      toast({
        title: t('dashboard.refundSuccess'),
        description: t('dashboard.refundSuccessDesc'),
      });
    },
    onError: () => {
      toast({
        title: t('dashboard.refundError'),
        description: t('dashboard.refundErrorDesc'),
        variant: "destructive",
      });
    },
  });

  const retryMerchandiseEmails = useMutation({
    mutationFn: async (orderId: string) => {
      const response = await apiRequest(
        "POST",
        `/api/admin/merchandise/orders/${orderId}/notifications/retry`,
      );
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/merchandise/orders"] });
      toast({
        title: t('dashboard.emailRetrySuccess'),
        description: t('dashboard.emailRetrySuccessDesc'),
      });
    },
    onError: () => {
      toast({
        title: t('dashboard.emailRetryError'),
        description: t('dashboard.emailRetryErrorDesc'),
        variant: "destructive",
      });
    },
  });

  const adminOrders = adminMerchandiseOrders ?? [];
  const attentionStatuses = new Set(["fulfillment_failed", "manual_review", "returned"]);
  const activeStatuses = new Set(["pending_payment", "processing", "submitted"]);
  const completedStatuses = new Set(["shipped", "cancelled"]);
  const normalizedAdminSearch = adminOrderSearch.trim().toLowerCase();
  const filteredAdminOrders = adminOrders.filter((order) => {
    const matchesFilter = adminOrderFilter === "all" ||
      (adminOrderFilter === "attention" && attentionStatuses.has(order.fulfillmentStatus)) ||
      (adminOrderFilter === "active" && activeStatuses.has(order.fulfillmentStatus)) ||
      (adminOrderFilter === "completed" && completedStatuses.has(order.fulfillmentStatus));
    if (!matchesFilter) return false;
    if (!normalizedAdminSearch) return true;
    return [order.id, order.userId, order.customerEmail, order.printfulOrderId]
      .some((value) => value?.toLowerCase().includes(normalizedAdminSearch));
  });
  const adminOrderCounts = {
    all: adminOrders.length,
    attention: adminOrders.filter((order) => attentionStatuses.has(order.fulfillmentStatus)).length,
    active: adminOrders.filter((order) => activeStatuses.has(order.fulfillmentStatus)).length,
    completed: adminOrders.filter((order) => completedStatuses.has(order.fulfillmentStatus)).length,
  };
  const organizationProgressByTripId = new globalThis.Map<number, number>(
    (tripOrganizationOverview ?? []).map((item) => [
      item.tripId,
      countCompletedTripOrganizationItems(item.status),
    ] as const),
  );

  if (!isAuthenticated) {
    return null; // Will redirect in useEffect
  }

  return (
    <div className="min-h-screen flex flex-col bg-light">
      <Header />
      
      <main id="main-content" tabIndex={-1} className="flex-grow py-10">
        <div className="container mx-auto px-4">
          <div className="mb-8">
            <h1 className="text-3xl font-bold font-poppins mb-2">
              {t('dashboard.welcome', { name: user?.firstName || user?.username || '' })}
            </h1>
            <p className="text-gray-600">{t('dashboard.subtitle')}</p>
          </div>
          
          <div className="flex items-center mb-8">
            <div className="bg-primary text-white p-2 rounded-full mr-4">
              <User className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-bold text-lg">{t('dashboard.account')}</h2>
              <p className="text-sm text-gray-600">{t('dashboard.accountDesc')}</p>
            </div>
          </div>
          
          <Tabs defaultValue="trips" className="w-full">
            <TabsList className="mb-6 h-auto flex-wrap">
              <TabsTrigger value="trips"><ListChecks className="mr-2 h-4 w-4" /> {t('dashboard.myTrips')}</TabsTrigger>
              <TabsTrigger value="merchandise"><Shirt className="mr-2 h-4 w-4" /> {t('dashboard.myMerchandise')}</TabsTrigger>
              {!coreEdition && user?.isAdmin && (
                <>
                  <TabsTrigger value="orderManagement">
                    <AlertTriangle className="mr-2 h-4 w-4" />
                    {t('dashboard.orderManagement')}
                  </TabsTrigger>
                  <TabsTrigger value="affiliateAnalytics">
                    <BarChart3 className="mr-2 h-4 w-4" />
                    {t('dashboard.productAnalytics')}
                  </TabsTrigger>
                </>
              )}
            </TabsList>
            
            <TabsContent value="trips">
              {isLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {[1, 2].map((i) => (
                    <Card key={i} className="shadow-md">
                      <CardHeader>
                        <Skeleton className="h-6 w-3/4 mb-2" />
                        <Skeleton className="h-4 w-1/2" />
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-2">
                          <Skeleton className="h-4 w-full" />
                          <Skeleton className="h-4 w-full" />
                          <Skeleton className="h-4 w-3/4" />
                        </div>
                      </CardContent>
                      <CardFooter>
                        <Skeleton className="h-10 w-full" />
                      </CardFooter>
                    </Card>
                  ))}
                </div>
              ) : error ? (
                <div className="text-center p-10">
                  <p className="text-red-500">{t('dashboard.errorTrips')}</p>
                </div>
              ) : trips && trips.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {trips.map((trip) => (
                    <Card key={trip.id} className="flex h-full flex-col shadow-md">
                      <CardHeader>
                        <div className="flex items-start justify-between gap-3">
                          <CardTitle className="leading-tight">{trip.name}</CardTitle>
                          <div className="shrink-0 rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-800">
                            {t(`dashboard.experienceType.${trip.experienceType}`)}
                          </div>
                        </div>
                        <CardDescription>
                          <div className="mt-1 flex items-center text-sm text-gray-500">
                            <Calendar className="mr-2 h-4 w-4" />
                            {trip.startDate} - {trip.endDate}
                          </div>
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex-1">
                        <div className="grid gap-3 text-sm sm:grid-cols-2">
                          <div className="flex items-start gap-2">
                            <Users className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span><span className="font-semibold">{t('dashboard.participants')}:</span> {trip.participants}</span>
                          </div>
                          <div className="flex items-start gap-2">
                            <PlaneTakeoff className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span><span className="font-semibold">{t('dashboard.departure')}:</span> {trip.departureCity || "—"}</span>
                          </div>
                          <div className="flex items-start gap-2 sm:col-span-2">
                            <Map className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span><span className="font-semibold">{t('dashboard.destinations')}:</span> {(trip.destinations ?? []).join(", ") || "—"}</span>
                          </div>
                          <div className="flex items-start gap-2 sm:col-span-2">
                            <GlassWater className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span><span className="font-semibold">{t('dashboard.activities')}:</span> {(trip.activities ?? []).slice(0, 2).join(", ") || "—"}
                              {(trip.activities ?? []).length > 2 ? ` ${t('dashboard.moreActivities', { count: (trip.activities ?? []).length - 2 })}` : ""}
                            </span>
                          </div>
                          <div className="flex items-start gap-2 sm:col-span-2">
                            <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span>
                              {tripOrganizationError
                                ? t("dashboard.organizationUnavailable")
                                : isLoadingTripOrganization
                                  ? t("dashboard.organizationLoading")
                                  : t("dashboard.organizationProgress", {
                                      completed: organizationProgressByTripId.get(trip.id) ?? 0,
                                      total: 3,
                                    })}
                            </span>
                          </div>
                        </div>
                      </CardContent>
                      <CardFooter className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          className="w-full bg-primary hover:bg-accent sm:flex-1"
                          onClick={() => setLocation(`/trips/${trip.id}`)}
                        >
                          {t('dashboard.openTripHub')}
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              className="w-full border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 sm:w-auto"
                              disabled={deleteTrip.isPending && deleteTrip.variables === trip.id}
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              {t('dashboard.deleteTrip')}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t('dashboard.deleteConfirmTitle')}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t('dashboard.deleteConfirmDesc', { name: trip.name })}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t('dashboard.deleteCancel')}</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-red-600 text-white hover:bg-red-700"
                                onClick={() => deleteTrip.mutate(trip.id)}
                              >
                                {t('dashboard.deleteConfirm')}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </CardFooter>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="text-center p-10 border-2 border-dashed border-gray-300 rounded-xl">
                  <h3 className="text-xl font-bold mb-2">{t('dashboard.noTrips')}</h3>
                  <p className="text-gray-600 mb-4">{t('dashboard.noTripsDesc')}</p>
                  <Button
                    className="bg-primary hover:bg-accent"
                    onClick={() => setLocation("/#trip-planning")}
                  >
                    Plan Your First Trip
                  </Button>
                </div>
              )}
            </TabsContent>
            
            <TabsContent value="merchandise">
              {isLoadingMerchandise ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Skeleton className="h-44 w-full" />
                  <Skeleton className="h-44 w-full" />
                </div>
              ) : merchandiseOrders?.length ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {merchandiseOrders.map((order) => (
                    <Card key={order.id}>
                      <CardHeader>
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <CardTitle>{t('dashboard.merchOrder')}</CardTitle>
                            <CardDescription>
                              {format(new Date(order.createdAt), "dd/MM/yyyy HH:mm")} · {order.brand === "byebride" ? "ByeBride" : "ByeBro"}
                            </CardDescription>
                          </div>
                          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold">
                            {t(`dashboard.orderStatus.${order.fulfillmentStatus}`)}
                          </span>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {order.items.map((item) => (
                          <div key={`${order.id}-${item.variantId}`} className="flex justify-between text-sm">
                            <span>{item.productName} · {item.variantName} × {item.quantity}</span>
                            <span>{(item.unitAmount * item.quantity / 100).toFixed(2)} {order.currency}</span>
                          </div>
                        ))}
                        <div className="flex justify-between text-sm">
                          <span>{t('dashboard.shipping')} · {order.shippingCountry}</span>
                          <span>{(order.shippingAmount / 100).toFixed(2)} {order.currency}</span>
                        </div>
                        <div className="border-t pt-2 text-right font-bold">
                          {(order.amountTotal / 100).toFixed(2)} {order.currency}
                        </div>
                        {order.trackingUrl && (
                          <a
                            href={order.trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-3 flex items-center gap-2 rounded-md bg-blue-50 p-3 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <Truck className="h-4 w-4" />
                            {t('dashboard.trackShipment')}
                            {order.shippingCarrier ? ` · ${order.shippingCarrier}` : ""}
                            {order.trackingNumber ? ` · ${order.trackingNumber}` : ""}
                          </a>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="text-center p-10 border-2 border-dashed border-gray-300 rounded-xl">
                  <h3 className="text-xl font-bold mb-2">{t('dashboard.noMerch')}</h3>
                  {!coreEdition && <p className="text-gray-600 mb-4">{t('dashboard.noMerchDesc')}</p>}
                  {!coreEdition && <Button
                    className="bg-primary hover:bg-accent"
                    onClick={() => setLocation("/merchandise")}
                  >
                    {t('dashboard.shopMerchandise')}
                  </Button>}
                </div>
              )}
            </TabsContent>

            {!coreEdition && user?.isAdmin && (
              <TabsContent value="orderManagement">
                <div className="mb-5 space-y-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="relative w-full md:max-w-md">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        type="search"
                        value={adminOrderSearch}
                        onChange={(event) => setAdminOrderSearch(event.target.value)}
                        placeholder={t('dashboard.searchOrders')}
                        className="h-10 w-full rounded-md border border-gray-300 bg-white pl-10 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => void refetchAdminMerchandise()}
                      disabled={isFetchingAdminMerchandise}
                    >
                      <RefreshCw className={`mr-2 h-4 w-4 ${isFetchingAdminMerchandise ? "animate-spin" : ""}`} />
                      {t('dashboard.refreshOrders')}
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                    {(["all", "attention", "active", "completed"] as const).map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setAdminOrderFilter(filter)}
                        className={`rounded-lg border p-3 text-left transition-colors ${adminOrderFilter === filter ? "border-primary bg-primary/10" : "border-gray-200 bg-white hover:bg-gray-50"}`}
                      >
                        <span className="block text-2xl font-bold">{adminOrderCounts[filter]}</span>
                        <span className="text-xs text-gray-600">{t(`dashboard.orderFilter.${filter}`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {isLoadingAdminMerchandise ? (
                  <div className="space-y-4">
                    <Skeleton className="h-40 w-full" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                ) : filteredAdminOrders.length ? (
                  <div className="space-y-4">
                    {filteredAdminOrders.map((order) => (
                      <Card key={`admin-${order.id}`}>
                        <CardHeader>
                          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                            <div>
                              <CardTitle className="text-base">#{order.id.slice(0, 8)}</CardTitle>
                              <CardDescription>
                                {format(new Date(order.createdAt), "dd/MM/yyyy HH:mm")} · {order.customerEmail || order.userId || t('dashboard.guestOrder')}
                              </CardDescription>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold">
                                {t(`dashboard.orderStatus.${order.fulfillmentStatus}`)}
                              </span>
                              <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800">
                                {(order.amountTotal / 100).toFixed(2)} {order.currency}
                              </span>
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          {order.notifications?.some((notification) => notification.status === "failed") && (
                            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                              <p className="font-semibold">{t('dashboard.emailDeliveryIssue')}</p>
                              <p>{t('dashboard.emailDeliveryIssueDesc')}</p>
                              {order.notifications.some((notification) =>
                                notification.status === "failed" && notification.attempts >= 5
                              ) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="mt-3 border-red-300 bg-white"
                                  onClick={() => retryMerchandiseEmails.mutate(order.id)}
                                  disabled={retryMerchandiseEmails.isPending}
                                >
                                  <RotateCcw className="mr-2 h-4 w-4" />
                                  {t('dashboard.retryOrderEmails')}
                                </Button>
                              )}
                            </div>
                          )}
                          <p className="text-sm text-gray-600">
                            {order.items.reduce((total, item) => total + item.quantity, 0)} {t('dashboard.items')} · {order.brand === "byebride" ? "ByeBride" : "ByeBro"}
                          </p>
                          {order.failureCode && (
                            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                              {t(`dashboard.failureCode.${order.failureCode}`)}
                            </div>
                          )}
                          {order.printfulOrderId && (
                            <p className="text-xs text-gray-500">
                              Printful #{order.printfulOrderId} · {order.printfulStatus || "—"}
                            </p>
                          )}
                          {order.fulfillmentStatus === "fulfillment_failed" && (
                            <Button
                              onClick={() => retryMerchandiseOrder.mutate(order.id)}
                              disabled={retryMerchandiseOrder.isPending}
                            >
                              <RotateCcw className="mr-2 h-4 w-4" />
                              {t('dashboard.retryPrintful')}
                            </Button>
                          )}
                          {order.paymentStatus === "paid" &&
                            order.printfulStatus &&
                            ((order.fulfillmentStatus === "submitted" &&
                              ["draft", "failed", "pending"].includes(order.printfulStatus)) ||
                              (order.fulfillmentStatus === "cancelled" &&
                                order.printfulStatus === "canceled")) && (
                            <Button
                              variant="destructive"
                              onClick={() => {
                                if (window.confirm(t('dashboard.refundConfirm'))) {
                                  refundMerchandiseOrder.mutate(order.id);
                                }
                              }}
                              disabled={refundMerchandiseOrder.isPending}
                            >
                              {order.fulfillmentStatus === "cancelled"
                                ? t('dashboard.completeRefund')
                                : t('dashboard.cancelAndRefund')}
                            </Button>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border-2 border-dashed border-gray-300 p-10 text-center">
                    <p className="text-gray-600">
                      {adminOrders.length ? t('dashboard.noMatchingOrders') : t('dashboard.noOrdersToManage')}
                    </p>
                  </div>
                )}
              </TabsContent>
            )}

            {!coreEdition && user?.isAdmin && (
              <TabsContent value="affiliateAnalytics">
                {isLoadingProductAnalytics ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <Skeleton className="h-32 w-full" />
                    <Skeleton className="h-32 w-full" />
                  </div>
                ) : productAnalytics ? (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-xl font-bold">{t('dashboard.productFunnel')}</h3>
                        <p className="text-sm text-gray-600">{t('dashboard.anonymousSessions')}</p>
                      </div>
                      <div className="flex gap-2" aria-label={t('dashboard.analyticsPeriod')}>
                        {([7, 30] as const).map((days) => (
                          <Button
                            key={days}
                            type="button"
                            variant={analyticsDays === days ? "default" : "outline"}
                            size="sm"
                            onClick={() => setAnalyticsDays(days)}
                          >
                            {t('dashboard.lastDays', { days: String(days) })}
                          </Button>
                        ))}
                      </div>
                    </div>

                    <Card>
                      <CardHeader>
                        <CardTitle>{t('dashboard.funnelSteps')}</CardTitle>
                      </CardHeader>
                      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {productAnalytics.funnel.map((step) => (
                          <div key={step.eventName} className="rounded-lg border p-4">
                            <p className="text-sm font-medium text-gray-600">
                              {t(`dashboard.analyticsEvent.${step.eventName}`)}
                            </p>
                            <p className="mt-1 text-3xl font-bold">{step.count}</p>
                            <p className="mt-1 text-xs text-gray-500">
                              {step.previousStepRate === null
                                ? t('dashboard.funnelStart')
                                : t('dashboard.fromPreviousStep', { rate: String(step.previousStepRate) })}
                            </p>
                          </div>
                        ))}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                          <MousePointerClick className="h-5 w-5" />
                          {t('dashboard.clicksByProvider')}
                        </CardTitle>
                        <CardDescription>{t('dashboard.providerClicksDescription')}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {(["aviasales", "booking", "getyourguide"] as const).map((providerName) => {
                          const provider = productAnalytics.providers.find((row) => row.key === providerName);
                          return (
                            <div key={providerName} className="flex items-center justify-between border-b pb-3 last:border-0">
                              <span className="font-medium capitalize">{providerName}</span>
                              <span className="text-sm text-gray-600">
                                {provider?.total ?? 0} {t('dashboard.clicks')}
                              </span>
                            </div>
                          );
                        })}
                      </CardContent>
                    </Card>
                  </div>
                ) : (
                  <p className="text-red-600">{t('dashboard.productAnalyticsError')}</p>
                )}
              </TabsContent>
            )}
          </Tabs>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}
