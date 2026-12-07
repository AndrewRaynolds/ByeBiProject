import GoogleSignInButton from "@/components/GoogleSignInButton";
import { useEffect, useMemo, useState } from "react";
import { useLocation, Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Loader2, ArrowLeft } from "lucide-react";
import { useTranslation } from "@/contexts/LanguageContext";
import { getSafePostAuthPath } from "@/lib/authNavigation";
import { coreEdition } from "@/lib/coreEdition";
import { trackProductEvent } from "@/lib/track";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function createLoginSchema(t: Translate) {
  return z.object({
    email: z.string().email(t("auth.emailInvalid")),
    password: z.string().min(1, t("auth.passwordRequired")),
  });
}

function createRegisterSchema(t: Translate) {
  return z.object({
    email: z.string().email(t("auth.emailInvalid")),
    password: z.string().min(6, t("auth.passwordTooShort")),
    username: z.string().optional(),
    fullName: z.string().optional(),
  });
}

type LoginFormValues = {
  email: string;
  password: string;
};

type RegisterFormValues = {
  email: string;
  password: string;
  username?: string;
  fullName?: string;
};

export default function AuthPage() {
  const { user, loginMutation, registerMutation } = useAuth();
  const [location, navigate] = useLocation();
  const [googlePending, setGooglePending] = useState(false);
  const [activeTab, setActiveTab] = useState<"login" | "register">(() =>
    new URLSearchParams(window.location.search).get("tab") === "register"
      ? "register"
      : "login",
  );
  const { t } = useTranslation();
  const loginSchema = useMemo(() => createLoginSchema(t), [t]);
  const registerSchema = useMemo(() => createRegisterSchema(t), [t]);
  const isBride = localStorage.getItem("selectedBrand") === "byebride";
  const authInputClassName = [
    "h-12 border-gray-500 bg-white text-gray-950 caret-gray-950",
    isBride ? "focus-visible:ring-pink-500" : "focus-visible:ring-red-500",
  ].join(" ");

  useEffect(() => trackProductEvent("auth_started"), []);

  useEffect(() => {
    if (registerMutation.isSuccess) trackProductEvent("signup_submitted");
  }, [registerMutation.isSuccess]);

  useEffect(() => {
    if (user) {
      navigate(getSafePostAuthPath(window.location.search));
    }
  }, [user, navigate]);

  useEffect(() => {
    setActiveTab(
      new URLSearchParams(window.location.search).get("tab") === "register"
        ? "register"
        : "login",
    );
  }, [location]);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const registerForm = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      email: "",
      password: "",
      username: "",
      fullName: "",
    },
  });

  const onLoginSubmit = (data: LoginFormValues) => {
    if (googlePending) return;
    loginMutation.mutate({ email: data.email, password: data.password });
  };

  const onRegisterSubmit = (data: RegisterFormValues) => {
    if (googlePending) return;
    registerMutation.mutate({
      email: data.email,
      password: data.password,
      username: data.username || undefined,
      fullName: data.fullName || undefined,
    });
  };

  return (
    <div className="flex min-h-screen">
      <div className="w-full lg:w-1/2 p-8 flex items-center justify-center bg-black text-white relative">
        <Button variant="ghost" asChild className="absolute top-4 left-4 text-gray-400 hover:text-white hover:bg-gray-800">
          <Link href="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            {t('auth.back')}
          </Link>
        </Button>
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <h2 className="mt-6 text-3xl font-bold text-white">
              {t('auth.welcomeTo')} <span className={isBride ? "text-pink-600" : "text-red-600"}>Bye</span>{isBride ? "Bride" : "Bro"}
            </h2>
            <p className="mt-2 text-sm text-gray-400">
              {t(isBride ? 'hero.bride.title' : 'hero.bro.title')}
            </p>
          </div>

          <GoogleSignInButton disabled={loginMutation.isPending || registerMutation.isPending} onPendingChange={setGooglePending} />

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "login" | "register")} className="mt-8">
            <TabsList className="grid w-full grid-cols-2 bg-gray-900">
              <TabsTrigger value="login" className={`text-white ${isBride ? "data-[state=active]:bg-pink-600" : "data-[state=active]:bg-red-600"}`}>{t('auth.login')}</TabsTrigger>
              <TabsTrigger value="register" className={`text-white ${isBride ? "data-[state=active]:bg-pink-600" : "data-[state=active]:bg-red-600"}`}>{t('auth.signup')}</TabsTrigger>
            </TabsList>

            <TabsContent value="login" className="mt-6">
              <Form {...loginForm}>
                <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="auth-page-form space-y-4">
                  <FormField
                    control={loginForm.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('auth.email')}</FormLabel>
                        <FormControl>
                          <Input
                            type="email"
                            autoComplete="email"
                            className={authInputClassName}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={loginForm.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('auth.password')}</FormLabel>
                        <FormControl>
                          <Input
                            type="password"
                            autoComplete="current-password"
                            className={authInputClassName}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="flex justify-end">
                    <Link
                      href="/auth/forgot-password"
                      className={`text-sm hover:underline ${isBride ? "text-pink-400" : "text-red-400"}`}
                    >
                      {t('auth.forgotPassword')}
                    </Link>
                  </div>

                  <Button
                    type="submit"
                    className={`w-full text-white ${isBride ? "bg-pink-600 hover:bg-pink-700" : "bg-red-600 hover:bg-red-700"}`}
                    disabled={googlePending || loginMutation.isPending}
                  >
                    {loginMutation.isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t('auth.loggingIn')}
                      </>
                    ) : (
                      t('auth.login')
                    )}
                  </Button>
                </form>
              </Form>
            </TabsContent>

            <TabsContent value="register" className="mt-6">
              <Form {...registerForm}>
                <form onSubmit={registerForm.handleSubmit(onRegisterSubmit)} className="auth-page-form space-y-4">
                  <FormField
                    control={registerForm.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('auth.email')}</FormLabel>
                        <FormControl>
                          <Input
                            type="email"
                            autoComplete="email"
                            className={authInputClassName}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={registerForm.control}
                    name="username"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('auth.usernameOptional')}</FormLabel>
                        <FormControl>
                          <Input
                            autoComplete="username"
                            className={authInputClassName}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={registerForm.control}
                    name="fullName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('auth.fullNameOptional')}</FormLabel>
                        <FormControl>
                          <Input
                            autoComplete="name"
                            className={authInputClassName}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={registerForm.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('auth.password')}</FormLabel>
                        <FormControl>
                          <Input
                            type="password"
                            autoComplete="new-password"
                            className={authInputClassName}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <Button
                    type="submit"
                    className={`w-full text-white ${isBride ? "bg-pink-600 hover:bg-pink-700" : "bg-red-600 hover:bg-red-700"}`}
                    disabled={googlePending || registerMutation.isPending}
                  >
                    {registerMutation.isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t('auth.registering')}
                      </>
                    ) : (
                      t('auth.createAccount')
                    )}
                  </Button>
                  <p className="text-center text-xs leading-relaxed text-gray-400">
                    {t('auth.legalPrefix')}{" "}
                    <Link href="/terms" className="underline hover:text-white">{t('footer.termsOfService')}</Link>
                    {" "}{t('auth.legalAnd')}{" "}
                    <Link href="/privacy" className="underline hover:text-white">{t('footer.privacyPolicy')}</Link>.
                  </p>
                </form>
              </Form>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <div
        className="hidden lg:block lg:w-1/2 bg-cover bg-center"
        style={{
          backgroundImage:
            "url('https://images.unsplash.com/photo-1566417713940-fe7c737a9ef2?ixlib=rb-1.2.1&auto=format&fit=crop&w=1950&q=80')",
        }}
      >
        <div className="h-full w-full p-12 flex flex-col justify-end bg-black bg-opacity-40">
          <div className="text-white">
            <h2 className="text-4xl font-bold mb-4">
              {t(isBride ? 'auth.sideTitleBride' : 'auth.sideTitle')}
            </h2>
            <p className="mb-6 text-lg">
              {t(isBride ? 'auth.sideDescBride' : 'auth.sideDesc')}
            </p>
            <div className="grid grid-cols-2 gap-4 text-sm">
              {!coreEdition && <div className="flex items-center">
                <span className="mr-2 text-white font-bold">✓</span> {t('auth.featureItineraries')}
              </div>}
              <div className="flex items-center">
                <span className="mr-2 text-white font-bold">✓</span> {t('auth.featureExpenses')}
              </div>
              <div className="flex items-center">
                <span className="mr-2 text-white font-bold">✓</span> {t('auth.featureDestinations')}
              </div>
              {!coreEdition && <div className="flex items-center">
                <span className="mr-2 text-white font-bold">✓</span> {t('auth.featureMerch')}
              </div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
