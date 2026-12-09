import { Link } from 'react-router';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Alert } from '@kolis/ui';
import { ESCROW_STEPS } from './Landing.tsx';

function Prose({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-3 text-lg text-slate-600">{intro}</p>
      <div className="mt-8 space-y-8 text-slate-700">{children}</div>
    </div>
  );
}

export function HowItWorks() {
  return (
    <Prose title="Comment ça marche" intro="KOLIS-BF met en relation acheteurs et vendeurs, et confie le paiement à un smart contract de séquestre qui applique des règles fixées à l'avance.">
      <section>
        <h2 className="text-xl font-semibold">Le parcours d'une commande</h2>
        <ol className="mt-4 space-y-4">
          {ESCROW_STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">{i + 1}</span>
              <div>
                <p className="font-medium text-slate-900">{s.title}</p>
                <p className="text-sm">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Prix, frais et conversion</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
          <li>Les prix sont affichés en FCFA. Le montant à payer en stablecoin est calculé avec un taux indicatif publié par KOLIS, arrondi au centime supérieur.</li>
          <li>Des frais de service fixes sont payés par l'acheteur, en plus du prix : le vendeur reçoit le prix intégral.</li>
          <li>Le montant exact (prix + frais), le jeton, le réseau et l'adresse du contrat sont affichés avant toute signature.</li>
          <li>Vous n'approuvez que le montant exact de la commande — jamais une autorisation illimitée.</li>
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Délais</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
          <li>Une autorisation de paiement est valable pendant une durée limitée ; passé ce délai, la commande expire et le stock est libéré.</li>
          <li>Après le dépôt, une période de protection s'ouvre. Si l'acheteur ne confirme pas ni n'ouvre de litige avant son terme, n'importe qui peut déclencher la libération au vendeur.</li>
          <li>Le vendeur peut à tout moment rembourser intégralement l'acheteur depuis son wallet.</li>
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Litiges et arbitrage</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
          <li>Le litige est enregistré par le contrat : la libération normale est bloquée et les fonds restent dans le séquestre d'origine.</li>
          <li>Chaque partie verse ses preuves (photos, documents, messages). Elles sont horodatées, hachées et ne peuvent plus être modifiées.</li>
          <li>Une répartition motivée est proposée par un administrateur et validée par un second, puis signée en chaîne par un quorum d'arbitres indépendants depuis leurs propres wallets.</li>
          <li>Chaque partie peut faire appel une fois pendant le délai d'appel : le quorum exigé augmente.</li>
          <li>Sans décision dans le délai d'arbitrage, l'acheteur est remboursé intégralement par le contrat.</li>
        </ul>
        <Alert tone="warning" className="mt-4" title="Ce que le contrat ne peut pas faire">
          Un smart contract ne peut pas constater qu'un colis est arrivé ou qu'un produit est conforme. Ces faits sont établis par l'examen humain des preuves ; le contrat garantit seulement que la décision finale respecte ses règles (quorum, délais, répartition).
        </Alert>
      </section>
      <p className="text-sm">
        <Link to="/register" className="font-medium text-brand-700 hover:underline">
          Créer un compte →
        </Link>
      </p>
    </Prose>
  );
}

export function SecurityPage() {
  const yes = ['Vous signez chaque opération depuis votre propre wallet (MetaMask, Trust Wallet, SafePal, TronLink…).', 'Approbation limitée au montant exact de la commande.', 'Adresse de réception vendeur prouvée par signature ; tout changement est soumis à un délai et historisé.', 'Documents d\'identité chiffrés, jamais publics, consultations journalisées.', 'Messages chiffrés au repos sur nos serveurs.'];
  const no = ['Nous ne demandons JAMAIS votre phrase de récupération (seed), votre clé privée ou le mot de passe de votre wallet.', 'Aucun administrateur ne peut retirer les fonds d\'un séquestre.', 'Nous ne présentons pas la messagerie comme chiffrée de bout en bout : en cas de litige, des agents habilités peuvent la consulter, avec justification et journalisation.'];
  return (
    <Prose title="Sécurité et limites" intro="Ce que KOLIS garantit, ce que KOLIS ne fait jamais, et les limites qu'il faut connaître.">
      <section>
        <h2 className="text-xl font-semibold">Ce que nous faisons</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {yes.map((t) => (
            <li key={t} className="flex gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden /> {t}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Ce que nous ne faisons jamais</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {no.map((t) => (
            <li key={t} className="flex gap-2">
              <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden /> {t}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <AlertTriangle className="size-5 text-amber-500" aria-hidden /> Phase de test
        </h2>
        <p className="mt-3 text-sm">
          La plateforme fonctionne actuellement exclusivement sur des réseaux de test (BNB Smart Chain Testnet, TRON Nile) avec des jetons de test sans valeur. Aucun paiement réel n'est possible. L'ouverture
          aux réseaux principaux nécessitera un audit de sécurité indépendant des contrats et une validation juridique et réglementaire (UEMOA). Le paiement Mobile Money n'est pas encore disponible.
        </p>
      </section>
    </Prose>
  );
}
