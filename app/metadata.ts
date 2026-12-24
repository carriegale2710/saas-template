import type { Metadata } from "next";
import { BRAND } from "@/config/brand";

export const metadata: Metadata = {
  title: BRAND.name,
  description: BRAND.description,
};
