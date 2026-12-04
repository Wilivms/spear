import type { Metadata } from "next";
import { Live } from "@/components/live/Live";

export const metadata: Metadata = {
  title: "S.P.E.A.R. · Live",
  description: "Try to bid with your own wallet, watch the auction block by block, read an agent's ENS passport.",
};

export default function LivePage() {
  return <Live />;
}
