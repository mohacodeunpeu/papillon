import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PAPILLON",
    short_name: "PAPILLON",
    description: "Say what is weighing on you. PAPILLON prepares the first move and finishes it when you say yes.",
    start_url: "/",
    display: "standalone",
    background_color: "#070a14",
    theme_color: "#070a14",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
