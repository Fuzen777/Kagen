/* eslint-disable react-refresh/only-export-components */
import type { ColorPreset, IconPickerOption } from "@fuzen/ui/core";
import {
  Baby,
  Banknote,
  Bike,
  BookOpen,
  Briefcase,
  Bus,
  Car,
  Coffee,
  Coins,
  CreditCard,
  Droplet,
  Dumbbell,
  Film,
  Flame,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  Heart,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Music,
  Package,
  PawPrint,
  Phone,
  PiggyBank,
  Pill,
  Plane,
  Receipt,
  Repeat,
  Shield,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Ticket,
  TrainFront,
  TrendingUp,
  Tv,
  Utensils,
  Wallet,
  Wifi,
  Wine,
  Wrench,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  // Income & Money
  wallet: Wallet,
  banknote: Banknote,
  coins: Coins,
  "piggy-bank": PiggyBank,
  "credit-card": CreditCard,
  landmark: Landmark,
  "trending-up": TrendingUp,
  briefcase: Briefcase,
  // Home & Bills
  home: Home,
  zap: Zap,
  droplet: Droplet,
  flame: Flame,
  wifi: Wifi,
  phone: Phone,
  wrench: Wrench,
  shield: Shield,
  // Food & Shopping
  "shopping-cart": ShoppingCart,
  "shopping-bag": ShoppingBag,
  utensils: Utensils,
  coffee: Coffee,
  wine: Wine,
  shirt: Shirt,
  package: Package,
  // Transport & Travel
  car: Car,
  fuel: Fuel,
  bus: Bus,
  "train-front": TrainFront,
  bike: Bike,
  plane: Plane,
  // Health & Family
  "heart-pulse": HeartPulse,
  pill: Pill,
  dumbbell: Dumbbell,
  baby: Baby,
  "paw-print": PawPrint,
  "graduation-cap": GraduationCap,
  // Subscriptions & Leisure
  tv: Tv,
  repeat: Repeat,
  "gamepad-2": Gamepad2,
  music: Music,
  film: Film,
  "book-open": BookOpen,
  ticket: Ticket,
  // Tech & Misc
  laptop: Laptop,
  smartphone: Smartphone,
  gift: Gift,
  heart: Heart,
  receipt: Receipt,
  sparkles: Sparkles,
};

export const CATEGORY_ICON_KEYS = Object.keys(CATEGORY_ICONS);

export const CATEGORY_ICON_OPTIONS: readonly IconPickerOption[] = [
  // Income & Money
  { id: "wallet", label: "Wallet", group: "Income & Money", keywords: ["income", "salary", "paycheck", "cash"] },
  { id: "banknote", label: "Banknote", group: "Income & Money", keywords: ["cash", "bill", "salary", "money", "euro"] },
  { id: "coins", label: "Coins", group: "Income & Money", keywords: ["change", "cash", "tips", "income"] },
  { id: "piggy-bank", label: "Savings", group: "Income & Money", keywords: ["save", "emergency", "fund", "reserve"] },
  { id: "credit-card", label: "Credit Card", group: "Income & Money", keywords: ["card", "payment", "debt", "bank"] },
  { id: "landmark", label: "Bank", group: "Income & Money", keywords: ["transfer", "loan", "mortgage", "interest"] },
  { id: "trending-up", label: "Investments", group: "Income & Money", keywords: ["stocks", "etf", "bonus", "growth"] },
  { id: "briefcase", label: "Work", group: "Income & Money", keywords: ["job", "freelance", "office", "business"] },
  // Home & Bills
  { id: "home", label: "Housing", group: "Home & Bills", keywords: ["rent", "mortgage", "apartment", "house"] },
  { id: "zap", label: "Electricity", group: "Home & Bills", keywords: ["power", "energy", "utility", "bill"] },
  { id: "droplet", label: "Water", group: "Home & Bills", keywords: ["utility", "bill", "utilities"] },
  { id: "flame", label: "Gas & Heating", group: "Home & Bills", keywords: ["energy", "heat", "utility", "bill"] },
  { id: "wifi", label: "Internet", group: "Home & Bills", keywords: ["fiber", "broadband", "utility", "box"] },
  { id: "phone", label: "Phone", group: "Home & Bills", keywords: ["mobile", "carrier", "telecom", "call"] },
  { id: "wrench", label: "Maintenance", group: "Home & Bills", keywords: ["repair", "tools", "diy", "plumber"] },
  { id: "shield", label: "Insurance", group: "Home & Bills", keywords: ["protection", "car", "home", "mutuelle"] },
  // Food & Shopping
  { id: "shopping-cart", label: "Groceries", group: "Food & Shopping", keywords: ["supermarket", "food", "lidl", "aldi", "market"] },
  { id: "shopping-bag", label: "Shopping", group: "Food & Shopping", keywords: ["retail", "store", "purchase", "clothes"] },
  { id: "utensils", label: "Dining", group: "Food & Shopping", keywords: ["restaurant", "food", "lunch", "dinner", "takeout"] },
  { id: "coffee", label: "Coffee", group: "Food & Shopping", keywords: ["cafe", "tea", "breakfast", "snack"] },
  { id: "wine", label: "Drinks", group: "Food & Shopping", keywords: ["bar", "pub", "night", "alcohol", "beer"] },
  { id: "shirt", label: "Clothing", group: "Food & Shopping", keywords: ["clothes", "apparel", "shoes", "wardrobe"] },
  { id: "package", label: "Deliveries", group: "Food & Shopping", keywords: ["amazon", "parcel", "shipping", "online"] },
  // Transport & Travel
  { id: "car", label: "Car", group: "Transport & Travel", keywords: ["auto", "vehicle", "parking", "toll", "drive"] },
  { id: "fuel", label: "Fuel", group: "Transport & Travel", keywords: ["gas", "petrol", "diesel", "station", "ev"] },
  { id: "bus", label: "Public Transit", group: "Transport & Travel", keywords: ["bus", "metro", "tram", "commute"] },
  { id: "train-front", label: "Train", group: "Transport & Travel", keywords: ["rail", "sncf", "metro", "commute", "pass"] },
  { id: "bike", label: "Bike", group: "Transport & Travel", keywords: ["bicycle", "cycling", "scooter", "commute"] },
  { id: "plane", label: "Travel", group: "Transport & Travel", keywords: ["flight", "vacation", "holiday", "hotel", "trip"] },
  // Health & Family
  { id: "heart-pulse", label: "Health", group: "Health & Family", keywords: ["doctor", "medical", "hospital", "care"] },
  { id: "pill", label: "Pharmacy", group: "Health & Family", keywords: ["medicine", "prescription", "drugstore", "health"] },
  { id: "dumbbell", label: "Fitness", group: "Health & Family", keywords: ["gym", "sport", "workout", "exercise"] },
  { id: "baby", label: "Family", group: "Health & Family", keywords: ["kids", "childcare", "baby", "school"] },
  { id: "paw-print", label: "Pets", group: "Health & Family", keywords: ["dog", "cat", "vet", "animal"] },
  { id: "graduation-cap", label: "Education", group: "Health & Family", keywords: ["school", "tuition", "course", "study"] },
  // Subscriptions & Leisure
  { id: "tv", label: "Streaming", group: "Subscriptions & Leisure", keywords: ["netflix", "disney", "video", "television"] },
  { id: "repeat", label: "Subscriptions", group: "Subscriptions & Leisure", keywords: ["recurring", "monthly", "membership"] },
  { id: "gamepad-2", label: "Games", group: "Subscriptions & Leisure", keywords: ["gaming", "steam", "console", "playstation"] },
  { id: "music", label: "Music", group: "Subscriptions & Leisure", keywords: ["spotify", "audio", "concert", "apple"] },
  { id: "film", label: "Cinema", group: "Subscriptions & Leisure", keywords: ["movie", "theater", "entertainment"] },
  { id: "book-open", label: "Books", group: "Subscriptions & Leisure", keywords: ["reading", "manga", "kindle", "library"] },
  { id: "ticket", label: "Events", group: "Subscriptions & Leisure", keywords: ["concert", "show", "outing", "tickets"] },
  // Tech & Misc
  { id: "laptop", label: "Tech", group: "Tech & Misc", keywords: ["computer", "software", "saas", "hardware"] },
  { id: "smartphone", label: "Mobile", group: "Tech & Misc", keywords: ["app", "device", "accessory", "phone"] },
  { id: "gift", label: "Gifts", group: "Tech & Misc", keywords: ["birthday", "christmas", "present"] },
  { id: "heart", label: "Donations", group: "Tech & Misc", keywords: ["charity", "giving", "support", "patreon"] },
  { id: "receipt", label: "Taxes & Fees", group: "Tech & Misc", keywords: ["tax", "fine", "fee", "admin", "invoice"] },
  { id: "sparkles", label: "Other", group: "Tech & Misc", keywords: ["misc", "general", "default", "extra"] },
];

export const DEFAULT_CATEGORY_COLORS: Readonly<Record<string, string>> = {
  income: "#22c55e",
  housing: "#60a5fa",
  utilities: "#eab308",
  subscriptions: "#a78bfa",
  groceries: "#4ade80",
  transport: "#38bdf8",
  dining: "#fb923c",
  health: "#f43f5e",
  games: "#c084fc",
  clothing: "#f472b6",
  gifts: "#fb7185",
  savings: "#d97706",
  other: "#14b8a6",
};

export const CATEGORY_COLOR_PRESETS: readonly ColorPreset[] = [
  { hex: "#22c55e", label: "Green" },
  { hex: "#4ade80", label: "Mint" },
  { hex: "#84cc16", label: "Lime" },
  { hex: "#14b8a6", label: "Teal" },
  { hex: "#38bdf8", label: "Sky" },
  { hex: "#60a5fa", label: "Blue" },
  { hex: "#818cf8", label: "Indigo" },
  { hex: "#a78bfa", label: "Violet" },
  { hex: "#c084fc", label: "Purple" },
  { hex: "#f472b6", label: "Pink" },
  { hex: "#fb7185", label: "Coral" },
  { hex: "#f43f5e", label: "Rose" },
  { hex: "#fb923c", label: "Orange" },
  { hex: "#d97706", label: "Gold" },
  { hex: "#eab308", label: "Amber" },
];

export function resolveCategoryColor(
  cat?: { id: string; color?: string | null } | null,
): string | null {
  if (!cat) return null;
  if (cat.color === "") return null;
  if (typeof cat.color === "string" && cat.color.trim().length > 0) {
    return cat.color.trim();
  }
  return DEFAULT_CATEGORY_COLORS[cat.id] ?? null;
}

export function CategoryIcon({
  name,
  size = 16,
  color,
  className = "",
}: {
  name: string;
  size?: number;
  color?: string | null;
  className?: string;
}) {
  const Icon = CATEGORY_ICONS[name] ?? Sparkles;
  return (
    <Icon
      size={size}
      strokeWidth={1.85}
      className={className}
      style={color ? { color } : undefined}
    />
  );
}
