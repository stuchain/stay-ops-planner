import { describe, expect, it } from "vitest";
import { render, screen } from "../intl";
import axe from "axe-core";
import { ApartmentRow, ROW_LABEL_WIDTH } from "@/ui/ApartmentRow";

async function expectNoViolations(container: HTMLElement) {
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations).toEqual([]);
}

describe("ApartmentRow", () => {
  it("default: name, capacity, children, 88px row", async () => {
    const { container } = render(
      <ApartmentRow name="Onar" capacity={4}>
        <div>track</div>
      </ApartmentRow>,
    );
    expect(screen.getByText("έως 4 άτομα")).toBeInTheDocument();
    expect(screen.getByText("track")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Onar" })).toHaveClass("h-row");
    expect(screen.queryByText("Ελεύθερο")).toBeNull();
    await expectNoViolations(container);
  });

  it("keeps the label cell's width in pixels, so the days line up at every text size", () => {
    render(<ApartmentRow name="Onar" capacity={4} />);
    const label = screen.getByText("έως 4 άτομα").parentElement!;
    expect(label.style.width).toBe(`${ROW_LABEL_WIDTH}px`);
  });

  it("free drop state", async () => {
    const { container } = render(<ApartmentRow name="Cosmos" capacity={3} dropState="free" />);
    expect(screen.getByText("Ελεύθερο")).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it("free but too small for the party says so in orange", async () => {
    const { container } = render(<ApartmentRow name="Iris" capacity={3} dropState="free" small />);
    expect(screen.getByText("Ελεύθερο, αλλά μικρό")).toHaveClass("text-warning-text");
    expect(screen.queryByText("Ελεύθερο")).toBeNull();
    await expectNoViolations(container);
  });

  it("busy drop state names the guest", async () => {
    const { container } = render(<ApartmentRow name="Iris" capacity={3} dropState="busy" busyGuest="Νίκος Π." />);
    expect(screen.getByText("Κλεισμένο: Νίκος Π.")).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it("inactive wins over drop state", async () => {
    const { container } = render(<ApartmentRow name="Helios" capacity={2} inactive dropState="free" />);
    expect(screen.getByText(/Απενεργοποιημένο/)).toBeInTheDocument();
    expect(screen.queryByText("Ελεύθερο")).toBeNull();
    await expectNoViolations(container);
  });
});
