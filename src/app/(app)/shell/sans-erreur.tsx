"use client";

import { Component, type ReactNode } from "react";
import { pourLeJournal } from "@/lib/journal";

/**
 * Un bloc qui arrive après le reste de la page (la pastille de l'icône, « Aussi à faire ») ne doit jamais emporter la page
 * avec lui : si son rendu échoue (réponse du serveur coupée avant lui, lecture qui lève), le bloc est absent et tout le reste
 * de l'écran reste en place. L'erreur va aux journaux du navigateur.
 */
export class SansErreur extends Component<{ children: ReactNode }, { echec: boolean }> {
  state = { echec: false };

  static getDerivedStateFromError() {
    return { echec: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Bloc absent :", pourLeJournal(error));
  }

  render() {
    return this.state.echec ? null : this.props.children;
  }
}
