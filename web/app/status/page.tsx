"use client";

import Link from "next/link";
import { useEffect } from "react";

// The status view became the pipeline page; keep old links working.
export default function Status() {
  useEffect(() => { window.location.replace("/pipeline/"); }, []);
  return (
    <div className="page-heading">
      <h1>This page has moved</h1>
      <p><Link href="/pipeline/">Go to How AgentWeather works</Link></p>
    </div>
  );
}
