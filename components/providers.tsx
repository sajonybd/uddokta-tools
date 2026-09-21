"use client";

import { SessionProvider } from "next-auth/react";

import { CartProvider } from "@/components/providers/cart-provider";
import { Toaster } from "sonner";

import { SessionListener } from "@/components/session-listener";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <SessionListener />
      <CartProvider>
        {children}
        <Toaster />
      </CartProvider>
    </SessionProvider>
  );
}
