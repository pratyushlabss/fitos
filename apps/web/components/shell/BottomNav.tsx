"use client";

import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dumbbell, Home, Salad, User, Users } from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { listConversations } from "@/lib/data/messaging";

const tabs = [
  { href: "/", label: "Home", icon: Home, also: ["/activity", "/recovery", "/coach"] },
  { href: "/workout", label: "Workout", icon: Dumbbell, also: [] },
  { href: "/nutrition", label: "Nutrition", icon: Salad, also: [] },
  { href: "/social", label: "Social", icon: Users, also: ["/chat"] },
  { href: "/profile", label: "Profile", icon: User, also: [] },
] as const;

const HIDDEN_ON = ["/login", "/onboarding"];

export function BottomNav() {
  const pathname = usePathname() ?? "/";
  const { status, profile } = useAuth();
  const conversations = useQuery({
    queryKey: ["conversations"],
    queryFn: listConversations,
    enabled: status === "signed_in" && Boolean(profile?.onboarded_at),
    refetchInterval: 60_000,
  });
  const unread = (conversations.data ?? []).reduce((sum, item) => sum + item.unread, 0);

  const reduced = useReducedMotion();

  if (status !== "signed_in" || HIDDEN_ON.some((route) => pathname.startsWith(route))) return null;

  // Floating liquid-glass tab bar. The active highlight is one shared element that springs between tabs.
  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-phone px-3 pb-[calc(env(safe-area-inset-bottom)+10px)]">
      <ul className="glass pointer-events-auto grid grid-cols-5 rounded-full p-1.5">
        {tabs.map((tab) => {
          const matches = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
          const active = matches(tab.href) || tab.also.some(matches);
          const Icon = tab.icon;
          const badge = tab.href === "/social" && unread > 0 ? (unread > 9 ? "9+" : String(unread)) : null;
          return (
            <li key={tab.href} className="relative">
              {active ? (
                <motion.span
                  layoutId="tab-highlight"
                  className="glass-thumb absolute inset-0 rounded-full"
                  transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38, mass: 0.8 }}
                  aria-hidden="true"
                />
              ) : null}
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`press relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-full text-[10px] tracking-wide transition-colors duration-200 ${
                  active ? "font-semibold text-max" : "text-muted"
                }`}
              >
                <Icon size={21} strokeWidth={active ? 2 : 1.6} className={`transition-transform duration-300 ${active ? "-translate-y-px scale-110" : ""}`} />
                {tab.label}
                {badge ? (
                  <span className="num absolute right-[calc(50%-20px)] top-1 min-w-[18px] rounded-full border border-bg bg-max px-1 text-center text-[10px] font-semibold leading-[16px] text-bg">
                    {badge}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
