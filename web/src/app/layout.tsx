import type { Metadata } from "next";
import { Doto, Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });
const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin"], weight: "400", style: ["italic"] });
const doto = Doto({ variable: "--font-doto", subsets: ["latin"], weight: ["600", "800"] });

export const metadata: Metadata = {
  title: "S.P.E.A.R. · Structured products sold sub hasta",
  description: "An onchain auction of structured notes where only verified, mandated agents may bid. Uniswap CCA, ENSv2 and Bloxchain on Sepolia.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${serif.variable} ${doto.variable}`}>
      <body>{children}</body>
    </html>
  );
}
