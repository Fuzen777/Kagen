/* eslint-disable react-refresh/only-export-components */
import {
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Film,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  Music,
  PawPrint,
  Phone,
  Plane,
  Repeat,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tv,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  wallet: Wallet,
  home: Home,
  zap: Zap,
  tv: Tv,
  "shopping-cart": ShoppingCart,
  car: Car,
  utensils: Utensils,
  "heart-pulse": HeartPulse,
  "gamepad-2": Gamepad2,
  shirt: Shirt,
  gift: Gift,
  sparkles: Sparkles,
  repeat: Repeat,
  "shopping-bag": ShoppingBag,
  coffee: Coffee,
  phone: Phone,
  wifi: Wifi,
  plane: Plane,
  "paw-print": PawPrint,
  "graduation-cap": GraduationCap,
  dumbbell: Dumbbell,
  music: Music,
  film: Film,
  briefcase: Briefcase,
  "credit-card": CreditCard,
  laptop: Laptop,
  wrench: Wrench,
};

export const CATEGORY_ICON_KEYS = Object.keys(CATEGORY_ICONS);

export function CategoryIcon({
  name,
  size = 16,
  className = "",
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const Icon = CATEGORY_ICONS[name] ?? Sparkles;
  return <Icon size={size} strokeWidth={1.85} className={className} />;
}
