import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicEventRegistration, RegistrationWithoutEvent } from "../../../components/events-management/PublicEventRegistration";

export const metadata: Metadata = {
  title: "Inscrição em evento",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function RegistrationPage() {
  return <Suspense fallback={<RegistrationWithoutEvent />}><PublicEventRegistration /></Suspense>;
}
