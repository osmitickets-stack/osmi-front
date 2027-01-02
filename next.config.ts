import type { NextConfig } from "next";
import { verifyCheckoutDocuments } from "./scripts/verify-checkout-documents.mjs";

verifyCheckoutDocuments(process.cwd(), process.env);

const nextConfig: NextConfig = {
  async headers() {
    const privateHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return ["/checkout", "/success", "/recuperar-boletos", "/dashboard"].map(source => ({ source, headers: privateHeaders }));
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },
};

export default nextConfig;
