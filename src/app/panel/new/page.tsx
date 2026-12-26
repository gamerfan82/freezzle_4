"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthModal from "@/components/AuthModal";
import NewListingWizard from "@/components/NewListingWizard";
import { useSession } from "@/components/SessionProvider";

/**
 * P5-C2.1 — new listings require a real authenticated backend USER identity.
 * Legacy dealer localStorage and local-only edit links are not accepted here.
 */
export default function NewListingPage() {
  const router = useRouter();
  const { status: sessionStatus, user } = useSession();
  const [showAuth, setShowAuth] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const isServerUser =
    sessionStatus === "authenticated" && !!user && user.role === "USER";

  useEffect(() => {
    if (sessionStatus === "initializing") {
      setShowAuth(false);
      setUnavailable(false);
      return;
    }
    if (isServerUser) {
      setShowAuth(false);
      setUnavailable(false);
      return;
    }
    if (sessionStatus === "authenticated") {
      setShowAuth(false);
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    setShowAuth(true);
  }, [sessionStatus, isServerUser]);

  const handleAuthSuccess = () => {
    setShowAuth(false);
  };

  if (unavailable) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-[var(--paper)] px-4"
        dir="rtl"
      >
        <div className="w-full max-w-[420px] text-center rounded-2xl border border-amber-200 bg-amber-50 p-8 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4 text-2xl font-bold">
            !
          </div>
          <h1 className="text-[18px] font-extrabold text-slate-900 mb-2">
            ثبت آگهی برای این حساب فعال نیست
          </h1>
          <p className="text-[14px] text-slate-600 leading-relaxed mb-6">
            ثبت آگهی جدید فقط با حساب کاربری عادی و از مسیر سرور انجام می‌شود.
          </p>
          <button
            type="button"
            onClick={() => router.replace("/panel")}
            className="px-5 py-3 rounded-xl border border-slate-200 bg-white text-[14px] font-bold text-slate-700 hover:bg-slate-50"
          >
            بازگشت به پنل
          </button>
        </div>
      </div>
    );
  }

  if (isServerUser) {
    return <NewListingWizard />;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--paper)]">
      <div className="text-[14px] text-[var(--muted)] font-medium">
        {showAuth ? "برای ثبت آگهی وارد شوید..." : "در حال بارگذاری..."}
      </div>
      <AuthModal
        open={showAuth}
        onClose={() => {
          setShowAuth(false);
          router.replace("/");
        }}
        variant="sell"
        redirectTo="/panel/new"
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
