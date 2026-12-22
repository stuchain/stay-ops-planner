// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IsoDate } from "@stay-ops/domain";
import { cleanup, render, screen, within } from "../intl";
import type { BookingDetails, CalendarBooking, CalendarRoom, Suggestion } from "@/api/types";
import { BookingPanel, type BookingPanelProps } from "@/features/calendar/BookingPanel";
import { DEFAULT_TEMPLATES } from "@/i18n/guestMessages/defaults";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/ui/Toast", () => ({ showToast: vi.fn(), undoToast: vi.fn() }));

let suggestions: Suggestion[];
const SUGGESTIONS: Suggestion[] = [
  { roomId: "onar", available: true, recommended: true, reasons: ["FREE"], warnings: [], blockedByGuest: null },
  { roomId: "iris", available: true, recommended: false, reasons: ["FREE"], warnings: [], blockedByGuest: null },
  {
    roomId: "cosmos",
    available: false,
    recommended: false,
    reasons: ["OVERLAP"],
    warnings: [],
    blockedByGuest: "Anna Papadopoulou",
  },
] as unknown as Suggestion[];

vi.mock("@/api/client", () => {
  const key = (name: string) => () => [name];
  const query = (name: string, data: () => unknown) => ({
    queryOptions: (input?: { bookingId: string }) => ({
      queryKey: [name, input?.bookingId],
      queryFn: async () => data(),
    }),
    pathKey: key(name),
  });
  const trpc = {
    calendar: { range: { pathKey: key("range") } },
    today: { summary: { pathKey: key("today") } },
    booking: {
      details: query("details", () => DETAILS),
      previousStays: query("previous", () => ({ sure: [], maybe: [] })),
      suggestions: query("suggestions", () => suggestions),
      history: query("history", () => []),
      messageTemplates: query("templates", () => ({ overrides: [], defaults: DEFAULT_TEMPLATES })),
      updateDetails: { mutationOptions: () => ({ mutationFn: async () => ({ version: 2 }) }) },
      resetField: { mutationOptions: () => ({ mutationFn: async () => ({ version: 2 }) }) },
      setGuestNote: { mutationOptions: () => ({ mutationFn: async () => ({ guestNote: null }) }) },
    },
  };
  return { useTRPC: () => trpc };
});

const DETAILS = {
  notes: null,
  phone: "+30 691 234 5678",
  guestNote: null,
  price: { kind: "confirmed", totalCents: 90000, netCents: 80000, foreignCurrency: false, currency: "EUR" },
  local: { guestName: null, partySize: null, notes: null },
} as unknown as BookingDetails;

const ROOMS = [
  { id: "onar", name: "Onar", color: "#2E7D6B", capacity: 4, isActive: true },
  { id: "iris", name: "Iris", color: "#6B4FA0", capacity: 3, isActive: true },
  { id: "cosmos", name: "Cosmos", color: "#C2562E", capacity: 4, isActive: true },
] as CalendarRoom[];

const booking = (over: Partial<CalendarBooking> = {}) => {
  const b = {
    id: "b1",
    version: 1,
    guestName: "Olivia Brown",
    checkin: "2030-10-19" as IsoDate,
    checkout: "2030-10-24" as IsoDate,
    nights: 5,
    partySize: 3,
    channel: "airbnb",
    status: "confirmed",
    assignment: null,
    ...over,
  } as CalendarBooking;
  // The apartment's nights follow the assignment unless a test gives its own pieces.
  return {
    ...b,
    pieces: over.pieces ?? (b.assignment ? [{ roomId: b.assignment.roomId, start: b.checkin, end: b.checkout }] : []),
  };
};

beforeEach(() => {
  suggestions = SUGGESTIONS;
});
afterEach(cleanup);

function show(b: CalendarBooking, onMove = vi.fn(), onDirtyChange = vi.fn(), extra: Partial<BookingPanelProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BookingPanel
        booking={b}
        rooms={ROOMS}
        today={"2030-10-01" as IsoDate}
        confirm={null}
        moving={false}
        onMove={onMove}
        onCancelConfirm={() => {}}
        onClose={() => {}}
        onDirtyChange={onDirtyChange}
        {...extra}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole("dialog");
}

const row = (panel: HTMLElement, name: string | RegExp) => within(panel).getByRole("button", { name });

describe("BookingPanel", () => {
  it("puts the facts on one line and the apartment choice first, the rest folded", async () => {
    const user = userEvent.setup();
    const onMove = vi.fn();
    const panel = show(booking(), onMove);

    expect(within(panel).getByRole("heading", { name: "Olivia Brown" })).toBeTruthy();
    expect(panel.textContent).toContain("Από: Airbnb");
    expect(panel.textContent).toContain("3 άτομα");
    expect(panel.textContent).not.toContain("Κανάλι");
    expect(within(panel).getByRole("heading", { name: "Σε ποιο διαμέρισμα;" })).toBeTruthy();

    const best = await within(panel).findByRole("button", { name: /^Μετακίνηση στο Onar\./ });
    expect(best.dataset.recommended).toBe("true");
    expect(best.textContent).toContain("Εδώ");
    const busy = within(panel).getByRole("button", { name: "Μετακίνηση στο Cosmos. Κλεισμένο: Anna Papadopoulou" });
    expect(busy).toBeDisabled();
    expect(busy.textContent).not.toContain("Εδώ");

    // The folded rows, in order, all closed but the price, which is read more often than changed.
    await within(panel).findByRole("button", { name: "Στείλτε μήνυμα" });
    const folds = within(panel)
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-expanded"))
      .map((b) => [b.textContent, b.getAttribute("aria-expanded")]);
    expect(folds).toEqual([
      ["Στείλτε μήνυμα", "false"],
      ["Σημείωση για τον επισκέπτη · καμία", "false"],
      [expect.stringMatching(/^Τιμή · 900\s€$/), "true"],
      ["Όνομα και άτομα · Olivia Brown, 3 άτομα", "false"],
      ["Ιστορικό αλλαγών", "false"],
    ]);
    expect(within(panel).getByRole("link", { name: /Εκτύπωση κάρτας άφιξης/ })).toBeTruthy();
    expect(within(panel).queryByRole("textbox", { name: "Το μήνυμα" })).toBeNull();

    await user.click(row(panel, "Στείλτε μήνυμα"));
    expect(row(panel, "Στείλτε μήνυμα").getAttribute("aria-expanded")).toBe("true");
    const text = (await within(panel).findByRole("textbox", { name: "Το μήνυμα" })) as HTMLTextAreaElement;
    // A +30 phone starts the message in Greek.
    expect(within(panel).getByRole("radio", { name: "Ελληνικά" })).toBeChecked();
    expect(text.value).not.toBe("");

    await user.click(best);
    expect(onMove).toHaveBeenCalledWith({ booking: expect.objectContaining({ id: "b1" }), roomId: "onar" });
  });

  it("says which apartment a placed booking is in and shows the list only on Αλλαγή διαμερίσματος", async () => {
    const user = userEvent.setup();
    const onMove = vi.fn();
    const panel = show(
      booking({ assignment: { roomId: "cosmos", pinned: false } } as Partial<CalendarBooking>),
      onMove,
    );

    expect(within(panel).getByRole("heading", { name: "Στο Cosmos" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /^Μετακίνηση στο / })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Βγάλτε την από το διαμέρισμα" })).toBeNull();

    await user.click(row(panel, "Αλλαγή διαμερίσματος"));
    expect(await within(panel).findByRole("button", { name: /^Μετακίνηση στο Onar\./ })).toBeEnabled();
    await user.click(row(panel, "Βγάλτε την από το διαμέρισμα"));
    expect(onMove).toHaveBeenCalledWith({ booking: expect.objectContaining({ id: "b1" }), roomId: null });
  });

  it("offers the next waiting booking right after one was placed", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const placed = booking({ assignment: { roomId: "cosmos", pinned: true } } as Partial<CalendarBooking>);
    const next = booking({ id: "b2", guestName: "Pierre Dubois" });
    const panel = show(placed, vi.fn(), vi.fn(), { next, onNext });
    expect(within(panel).getByText("Περιμένει ακόμα: Pierre Dubois")).toBeTruthy();
    await user.click(row(panel, "Επόμενη κράτηση"));
    expect(onNext).toHaveBeenCalledWith("b2");
  });

  it("keeps Αλλαγή στοιχείων open while the form has unsaved changes", async () => {
    const user = userEvent.setup();
    const onDirty = vi.fn();
    const panel = show(booking(), vi.fn(), onDirty);

    await user.click(await within(panel).findByRole("button", { name: "Όνομα και άτομα · Olivia Brown, 3 άτομα" }));
    await user.click(row(panel, "Αλλαγή"));
    await user.type(within(panel).getByLabelText("Όνομα επισκέπτη"), " Jr");
    expect(onDirty).toHaveBeenLastCalledWith(true);

    await user.click(row(panel, "Όνομα και άτομα · Olivia Brown, 3 άτομα"));
    expect(row(panel, "Όνομα και άτομα · Olivia Brown, 3 άτομα").getAttribute("aria-expanded")).toBe("true");
    expect(within(panel).getByLabelText("Όνομα επισκέπτη")).toBeVisible();

    await user.click(row(panel, "Άκυρο"));
    expect(onDirty).toHaveBeenLastCalledWith(false);
    await user.click(row(panel, "Όνομα και άτομα · Olivia Brown, 3 άτομα"));
    expect(row(panel, "Όνομα και άτομα · Olivia Brown, 3 άτομα").getAttribute("aria-expanded")).toBe("false");
  });

  it("warns when every free apartment is too small, and never shows a small one as the green choice", async () => {
    suggestions = [
      {
        roomId: "iris",
        available: true,
        recommended: true,
        reasons: ["FREE"],
        warnings: ["OVER_CAPACITY"],
        blockedByGuest: null,
      },
      {
        roomId: "onar",
        available: false,
        recommended: false,
        reasons: ["OVERLAP"],
        warnings: [],
        blockedByGuest: "Anna",
      },
      {
        roomId: "cosmos",
        available: false,
        recommended: false,
        reasons: ["OVERLAP"],
        warnings: [],
        blockedByGuest: "Maria",
      },
    ] as unknown as Suggestion[];
    const onMove = vi.fn();
    const panel = show(booking({ partySize: 4 }), onMove);

    expect(await within(panel).findByTestId("none-fits")).toHaveTextContent(
      "Κανένα διαμέρισμα για 4 άτομα δεν είναι ελεύθερο αυτές τις μέρες.",
    );
    expect(panel.textContent).toContain("Πατήστε «Εδώ» στο διαμέρισμα που θέλετε.");
    const iris = within(panel).getByRole("button", { name: /^Μετακίνηση στο Iris\./ });
    expect(iris.dataset.recommended).toBeUndefined();
    expect(iris.dataset.small).toBe("true");
    expect(iris.textContent).toContain("Μικρό: χωράει 3, η κράτηση έχει 4 άτομα");
    expect(iris.textContent).toContain("Εδώ, ούτως ή άλλως");
    // Still allowed: he may know better (a baby cot, a sofa bed).
    await userEvent.setup().click(iris);
    expect(onMove).toHaveBeenCalledWith({ booking: expect.objectContaining({ id: "b1" }), roomId: "iris" });
  });

  it("shows no warning when one free apartment fits the party", async () => {
    suggestions = [
      { roomId: "onar", available: true, recommended: true, reasons: ["FREE"], warnings: [], blockedByGuest: null },
      {
        roomId: "iris",
        available: true,
        recommended: false,
        reasons: ["FREE"],
        warnings: ["OVER_CAPACITY"],
        blockedByGuest: null,
      },
    ] as unknown as Suggestion[];
    const panel = show(booking({ partySize: 4 }));
    const onar = await within(panel).findByRole("button", { name: /^Μετακίνηση στο Onar\./ });
    expect(onar.dataset.recommended).toBe("true");
    expect(within(panel).queryByTestId("none-fits")).toBeNull();
    expect(within(panel).getByRole("button", { name: /^Μετακίνηση στο Iris\./ }).textContent).toContain(
      "Εδώ, ούτως ή άλλως",
    );
  });

  it("shows the start of the guest note in its row title", async () => {
    const { noteLabel, editLabel } = await import("@/features/calendar/BookingPanel");
    const t = ((key: string, values?: Record<string, unknown>) =>
      key === "noteRowNone"
        ? "none"
        : key === "noteRow"
          ? `note:${String(values?.note)}`
          : `${key}:${JSON.stringify(values)}`) as never;
    expect(noteLabel(t, null)).toBe("none");
    expect(noteLabel(t, "   ")).toBe("none");
    expect(noteLabel(t, "Late\n  arrival")).toBe("note:Late arrival");
    expect(noteLabel(t, "x".repeat(60))).toBe(`note:${"x".repeat(39)}…`);
    expect(editLabel(t, { guestName: null, partySize: null }, "No name")).toBe('editRowNoParty:{"name":"No name"}');
  });
});
