import { PartyPopper } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LoyaltySettingsForm } from "@/components/loyalty/loyalty-settings-form";
import { ReminderSettingsForm } from "@/components/reminders/reminder-settings-form";
import { LogoUploader } from "@/components/settings/logo-uploader";
import { SalonSettingsForm } from "@/components/settings/salon-settings-form";
import { EditUserButton, NewUserButton, PinButton, ResetPasswordButton } from "@/components/settings/user-dialogs";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { auditEntityHref, formatAuditDetails } from "@/lib/audit-format";
import { AUDIT_LABELS } from "@/lib/audit-labels";
import { ROLE_LABELS } from "@/lib/domain/constants";
import { can } from "@/lib/domain/permissions";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { appBaseUrl, loyaltyJoinUrl } from "@/server/app-url";
import { requirePageAuth } from "@/server/auth/guard";
import { param } from "@/server/period";
import { getLoyaltySettings } from "@/server/queries/loyalty";
import { getReminderSettings } from "@/server/queries/reminders";
import { CONTROL_ACTIONS, getSalonProfile, listAuditLogs, listEmployees, listUsers } from "@/server/queries/records";
import { DEFAULT_OPENING_HOURS } from "@/server/services/settings";

export const metadata: Metadata = { title: "Paramètres" };

const TABS = [
  { key: "salon", label: "Salon et ticket", permission: "settings.salon" },
  { key: "fidelite", label: "Fidélité", permission: "settings.salon" },
  { key: "relances", label: "Relances", permission: "settings.salon" },
  { key: "equipe", label: "Accès de l'équipe", permission: "settings.users" },
  { key: "journal", label: "Journal d'activité", permission: "audit.view" },
] as const;

export default async function SettingsPage({ searchParams }: PageProps<"/parametres">) {
  const { user, salon } = await requirePageAuth(["settings.salon", "settings.users"]);
  const sp = await searchParams;
  const tabs = TABS.filter((t) => can(user.role, t.permission));
  const tab = tabs.find((t) => t.key === param(sp, "onglet")) ?? tabs[0];
  const welcome = param(sp, "bienvenue") === "1";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="Configuration" title="Paramètres" className="mb-0 sm:mb-0" />

      {welcome && (
        <div className="rounded-asym border-brand/30 bg-brand-soft/50 flex gap-4 border p-5">
          <PartyPopper className="text-brand mt-0.5 size-6 shrink-0" />
          <div className="text-[15px]">
            <div className="font-bold">Votre salon est créé.</div>
            <ol className="text-muted-foreground mt-2 list-decimal space-y-1 pl-5">
              <li>Vérifiez les informations, les horaires et la largeur du ticket ci-dessous.</li>
              <li>
                Ajoutez vos{" "}
                <Link className="text-foreground font-semibold underline" href="/coiffeurs">
                  coiffeurs
                </Link>{" "}
                et vos{" "}
                <Link className="text-foreground font-semibold underline" href="/prestations">
                  prestations
                </Link>
                .
              </li>
              <li>Créez les accès de l&apos;équipe dans l&apos;onglet « Accès de l&apos;équipe ».</li>
              <li>
                Ouvrez la{" "}
                <Link className="text-foreground font-semibold underline" href="/caisse">
                  caisse
                </Link>{" "}
                et encaissez votre première vente.
              </li>
            </ol>
          </div>
        </div>
      )}

      <nav className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Sections">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/parametres?onglet=${t.key}`}
            scroll={false}
            className={cn(
              "rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
              t.key === tab.key
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card hover:bg-muted",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab.key === "salon" && <SalonTab salonId={salon.id} />}
      {tab.key === "fidelite" && <LoyaltyTab salonId={salon.id} salonName={salon.name} />}
      {tab.key === "relances" && <RemindersTab salonId={salon.id} />}
      {tab.key === "equipe" && <TeamTab salonId={salon.id} currentUserId={user.id} />}
      {tab.key === "journal" && (
        <AuditTab
          salonId={salon.id}
          tz={salon.timezone}
          page={Number(param(sp, "page") ?? 1) || 1}
          controls={param(sp, "filtre") === "controles"}
        />
      )}
    </div>
  );
}

async function SalonTab({ salonId }: { salonId: string }) {
  const profile = await getSalonProfile(salonId);
  if (!profile) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <SalonSettingsForm
        defaultValues={{
          name: profile.name,
          address: profile.address ?? "",
          phone: profile.phone ?? "",
          email: profile.email ?? "",
          currency: profile.currency,
          timezone: profile.timezone,
          receiptFooter: profile.settings.receiptFooter ?? "",
          receiptWidth: profile.settings.receiptWidth ?? 80,
          homeTravelFee: profile.settings.homeTravelFee ?? 0,
          varianceNoteRequiredFor: profile.settings.varianceNoteRequiredFor ?? ["CASHIER"],
          openingHours: profile.openingHours ?? DEFAULT_OPENING_HOURS,
        }}
      />
      <div className="order-first lg:order-none">
        <LogoUploader logoUrl={profile.logoFileId ? `/api/files/${profile.logoFileId}` : null} />
      </div>
    </div>
  );
}

async function LoyaltyTab({ salonId, salonName }: { salonId: string; salonName: string }) {
  const [config, base] = await Promise.all([getLoyaltySettings(salonId), appBaseUrl()]);
  return <LoyaltySettingsForm config={config} joinUrl={loyaltyJoinUrl(base, salonId)} salonName={salonName} />;
}

async function RemindersTab({ salonId }: { salonId: string }) {
  return <ReminderSettingsForm settings={await getReminderSettings(salonId)} />;
}

async function TeamTab({ salonId, currentUserId }: { salonId: string; currentUserId: string }) {
  const [users, employees] = await Promise.all([listUsers(salonId), listEmployees(salonId)]);
  const options = employees.map(({ employee: e }) => ({ id: e.id, name: `${e.firstName} ${e.lastName}`.trim() }));
  const names = new Map(options.map((o) => [o.id, o.name]));
  return (
    <Card>
      <div className="border-border flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground text-[15px]">
          Chaque personne a son propre accès : les ventes, dépenses et corrections sont tracées à son nom.
        </p>
        <NewUserButton employees={options} />
      </div>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Personne</TableHead>
              <TableHead className="hidden sm:table-cell">Rôle</TableHead>
              <TableHead className="hidden md:table-cell">Dernière connexion</TableHead>
              <TableHead className="w-32 pr-3 sm:pr-5" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id} className={cn(!u.isActive && "opacity-55")}>
                <TableCell className="pl-5">
                  <div className="font-semibold">
                    {u.fullName}
                    {u.id === currentUserId && (
                      <span className="text-muted-foreground ml-2 text-sm font-medium">(vous)</span>
                    )}
                  </div>
                  <div className="text-muted-foreground text-sm">Identifiant : {u.email}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">
                    <Badge variant={u.role === "OWNER" ? "brand" : "default"}>{ROLE_LABELS[u.role]}</Badge>
                    {!u.isActive && <Badge variant="outline">Désactivé</Badge>}
                  </div>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={u.role === "OWNER" ? "brand" : "default"}>{ROLE_LABELS[u.role]}</Badge>
                    {!u.isActive && <Badge variant="outline">Désactivé</Badge>}
                  </div>
                  {u.employeeId && (
                    <div className="text-muted-foreground mt-1 text-sm">Fiche : {names.get(u.employeeId) ?? "—"}</div>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground hidden text-sm md:table-cell">
                  {u.lastLoginAt ? formatDate(u.lastLoginAt, "d MMM yyyy à HH:mm") : "Jamais"}
                </TableCell>
                <TableCell className="pr-5">
                  <div className="flex justify-end gap-1">
                    {(u.role === "OWNER" || u.role === "MANAGER") && <PinButton user={u} hasPin={u.hasPin} />}
                    <ResetPasswordButton user={u} />
                    <EditUserButton user={u} employees={options} isSelf={u.id === currentUserId} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

async function AuditTab({
  salonId,
  tz,
  page,
  controls,
}: {
  salonId: string;
  tz: string;
  page: number;
  controls: boolean;
}) {
  const logs = await listAuditLogs(salonId, page, controls ? CONTROL_ACTIONS : undefined);
  const filters = [
    { key: null, label: "Tout" },
    { key: "controles", label: "Contrôles de caisse" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <Link
            key={f.label}
            href={`/parametres?onglet=journal${f.key ? `&filtre=${f.key}` : ""}`}
            scroll={false}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-semibold",
              (f.key === "controles") === controls
                ? "border-brand bg-brand-soft text-brand-deep"
                : "border-border bg-card hover:bg-muted",
            )}
            data-testid={f.key ? "journal-controls" : undefined}
          >
            {f.label}
          </Link>
        ))}
        {controls && (
          <span className="text-muted-foreground text-sm">
            Annulations, remboursements, réductions, prix modifiés, codes PIN faux et dépenses supprimées.
          </span>
        )}
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Date</TableHead>
                <TableHead>Action</TableHead>
                <TableHead className="hidden md:table-cell">Détails</TableHead>
                <TableHead className="pr-5">Par</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.rows.map((l) => {
                const href = auditEntityHref(l.entityType, l.entityId);
                const label = AUDIT_LABELS[l.action] ?? l.action;
                return (
                  <TableRow key={l.id}>
                    <TableCell className="text-muted-foreground pl-5 text-sm whitespace-nowrap">
                      {formatDate(l.createdAt, "d MMM HH:mm", tz)}
                    </TableCell>
                    <TableCell className="font-semibold">
                      {href ? (
                        <Link href={href} className="underline-offset-2 hover:underline">
                          {label}
                        </Link>
                      ) : (
                        label
                      )}
                      <div className="text-muted-foreground text-sm font-normal md:hidden">
                        {formatAuditDetails(l.metadata, 90)}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden max-w-[420px] text-sm md:table-cell">
                      {formatAuditDetails(l.metadata)}
                    </TableCell>
                    <TableCell className="pr-5 text-sm">
                      {l.userName ?? "Système"}
                      {typeof l.metadata?.approvedBy === "string" && l.metadata.approvedBy !== l.userName && (
                        <div className="text-muted-foreground text-xs">validé par {l.metadata.approvedBy}</div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pagination
        page={logs.page}
        pageCount={logs.pageCount}
        searchParams={controls ? { onglet: "journal", filtre: "controles" } : { onglet: "journal" }}
        basePath="/parametres"
      />
    </div>
  );
}
