"use client";

import { ChevronsUpDown, KeyRound, LogOut } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { Menu, menuItemClass } from "@/components/ui/menu";
import { signOut } from "../../login/actions";

/** Actions du compte, partagées par le menu du compte et la feuille « Plus ». */
export function AccountActions({ itemClassName, role, onNavigate }: { itemClassName: string; role?: "menuitem"; onNavigate?: () => void }) {
  return (
    <>
      <Link href="/mot-de-passe" role={role} className={itemClassName} onClick={onNavigate}>
        <KeyRound aria-hidden />
        Changer mon mot de passe
      </Link>
      <form action={signOut}>
        <button type="submit" role={role} className={itemClassName}>
          <LogOut aria-hidden />
          Se déconnecter
        </button>
      </form>
    </>
  );
}

/** Bouton du compte (initiales) et son menu ; variante « sidebar » avec le nom, « compact » pour la barre du téléphone. */
export function AccountMenu({ name, email, variant }: { name: string; email: string; variant: "sidebar" | "compact" }) {
  const header = (
    <div className="px-3 pt-2 pb-2.5">
      <p className="truncate text-[15px] font-medium text-fg">{name}</p>
      <p className="truncate text-small text-muted">{email}</p>
    </div>
  );

  if (variant === "compact") {
    return (
      <Menu
        label="Mon compte"
        placement="bottom-end"
        triggerClassName="grid size-10 place-items-center rounded-full hover:bg-surface-2"
        trigger={<Avatar name={name} />}
      >
        {header}
        <div className="my-1 border-t border-line" />
        <AccountActions role="menuitem" itemClassName={menuItemClass} />
      </Menu>
    );
  }

  return (
    <Menu
      label="Mon compte"
      placement="top-stretch"
      className="w-full"
      triggerClassName="flex h-12 w-full items-center gap-3 rounded-row px-2 text-left hover:bg-surface-2 aria-expanded:bg-surface-2"
      trigger={
        <>
          <Avatar name={name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-small font-medium text-fg">{name}</span>
            <span className="block truncate text-micro text-muted">{email}</span>
          </span>
          <ChevronsUpDown className="size-4 text-faint" aria-hidden />
        </>
      }
    >
      <AccountActions role="menuitem" itemClassName={menuItemClass} />
    </Menu>
  );
}
