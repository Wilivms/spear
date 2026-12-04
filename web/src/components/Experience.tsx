"use client";

import { useEffect, useState } from "react";
import { loadFeed, type Feed } from "@/lib/feed";
import { SmoothScroll } from "./SmoothScroll";
import { ParticleCanvas } from "./ParticleCanvas";
import { Cursor } from "./Cursor";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { Story } from "./Story";
import { Products } from "./Products";
import { Gate } from "./Gate";
import { Reasoning } from "./Reasoning";
import { Marquee } from "./Marquee";
import { Footer } from "./Footer";

export function Experience() {
  const [feed, setFeed] = useState<Feed | null>(null);
  useEffect(() => {
    loadFeed().then(setFeed).catch(() => setFeed(null));
  }, []);
  return (
    <>
      <SmoothScroll />
      <ParticleCanvas />
      <Cursor />
      <Header feed={feed} />
      <main>
        <Hero />
        <Story />
        <Products feed={feed} />
        <Gate feed={feed} />
        <Reasoning feed={feed} />
        <Marquee />
      </main>
      <Footer />
    </>
  );
}
