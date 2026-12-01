import type { ModuleIcon as ModuleIconName } from "@panel/core/modules";
import { CalendarDays, House, Printer, Server, ShoppingCart, Store, UtensilsCrossed, Wallet, type LucideProps } from "lucide-react";
import type { ComponentType } from "react";

const icons: Record<ModuleIconName, ComponentType<LucideProps>> = {
  server: Server,
  "shopping-cart": ShoppingCart,
  calendar: CalendarDays,
  wallet: Wallet,
  utensils: UtensilsCrossed,
  store: Store,
  home: House,
  printer: Printer,
};

export function ModuleIcon({ name, ...props }: { name: ModuleIconName } & LucideProps) {
  const Icon = icons[name];
  return <Icon aria-hidden {...props} />;
}
