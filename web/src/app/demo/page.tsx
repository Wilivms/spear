import type { Metadata } from "next";
import { Demo } from "@/components/demo/Demo";

export const metadata: Metadata = {
  title: "S.P.E.A.R. · Replay run 5 with your mandate",
  description: "Delegate to an agent: set a budget, a risk class and a margin, and see what the real agent code would have done in run 5, with the real prices and fixings from Sepolia.",
};

export default function DemoPage() {
  return <Demo />;
}
