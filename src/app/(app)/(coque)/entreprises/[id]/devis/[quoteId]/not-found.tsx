import { FileX } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";

/** Devis supprimé ou lien d'un autre devis : sans paramètres ici, le retour mène à la liste des entreprises. */
export default function QuoteNotFound() {
  return (
    <Panel>
      <EmptyState
        icon={<FileX aria-hidden />}
        title={
          <span role="heading" aria-level={1}>
            Ce devis n&apos;existe plus
          </span>
        }
        action={
          <ButtonLink href="/entreprises" variant="primary">
            Voir les entreprises
          </ButtonLink>
        }
      >
        Il a peut-être été supprimé.
      </EmptyState>
    </Panel>
  );
}
