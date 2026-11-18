"use client";

import { Component, type ReactNode } from "react";
import { pourLeJournal } from "@/lib/journal";

/**
 * Un bloc qui arrive après le reste de la page (la pastille de l'icône, un bloc d'Aujourd'hui ou de Chantiers) ne doit jamais
 * emporter la page avec lui : si son rendu échoue (réponse du serveur coupée avant lui, lecture qui lève), tout le reste de
 * l'écran reste en place, et le bloc est absent, ou remplacé par `secours` (son message avec « Réessayer »). L'erreur va aux
 * journaux du navigateur.
 */
export class SansErreur extends Component<{ children: ReactNode; secours?: ReactNode }, { echec: boolean }> {
  state = { echec: false };

  static getDerivedStateFromError() {
    return { echec: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Bloc absent :", pourLeJournal(error));
  }

  /** La page a été relue (« Réessayer ») : le bloc reçoit un nouveau contenu, il repart ; il ne reste pas sur son échec. */
  componentDidUpdate(avant: { children: ReactNode }) {
    if (this.state.echec && avant.children !== this.props.children) this.setState({ echec: false });
  }

  render() {
    return this.state.echec ? (this.props.secours ?? null) : this.props.children;
  }
}
