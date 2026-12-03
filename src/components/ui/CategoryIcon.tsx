"use client";

import React from "react";
import {
  Banknote,
  Bus,
  Car,
  CircleDollarSign,
  Coins,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Monitor,
  MoreHorizontal,
  PawPrint,
  ShoppingBag,
  Sparkles,
  Tag,
  TrendingUp,
  User,
  Utensils,
  type LucideIcon,
} from "lucide-react";

// Mapa flexible de íconos Lucide soportando PascalCase y kebab-case por retrocompatibilidad
const ICON_MAP: Record<string, LucideIcon> = {
  utensils: Utensils,
  shoppingbag: ShoppingBag,
  "shopping-bag": ShoppingBag,
  home: Home,
  bus: Bus,
  car: Car,
  user: User,
  monitor: Monitor,
  coins: Coins,
  trendingup: TrendingUp,
  "trending-up": TrendingUp,
  circledollarsign: CircleDollarSign,
  "circle-dollar-sign": CircleDollarSign,
  morehorizontal: MoreHorizontal,
  "more-horizontal": MoreHorizontal,
  heartpulse: HeartPulse,
  "heart-pulse": HeartPulse,
  graduationcap: GraduationCap,
  "graduation-cap": GraduationCap,
  pawprint: PawPrint,
  "paw-print": PawPrint,
  sparkles: Sparkles,
  landmark: Landmark,
  banknote: Banknote,
  tag: Tag,
};

export function CategoryIcon({
  name,
  className = "h-4 w-4",
  style,
}: {
  name?: string | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  const key = (name || "tag").toLowerCase().trim();
  const Icon = ICON_MAP[key] || Tag;
  return <Icon className={className} style={style} />;
}