import { describe, expect, it } from "vitest";
import { catalogDe } from "./catalogDe";

describe("the voice and recognition catalogue in German", () => {
  it("translates the recognition models", () => {
    expect(catalogDe("Small (recommended)")).toBe("Small (empfohlen)");
    expect(catalogDe("~190 MB · about 1 s per command · good with technical terms")).toBe("~190 MB · etwa 1 s pro Befehl · gut mit Fachbegriffen");
  });
  it("translates the voice hints word by word", () => {
    expect(catalogDe("German · male · natural, calm and even (~117 Hz)")).toBe("Deutsch · männlich · natürlich, ruhig und gleichmäßig (~117 Hz)");
    expect(catalogDe("German · female · natural, low and unhurried (~169 Hz)")).toBe("Deutsch · weiblich · natürlich, tief und gemächlich (~169 Hz)");
    expect(catalogDe("German · female · bright and the clearest German woman")).toBe("Deutsch · weiblich · hell und die klarste deutsche Frauenstimme");
    expect(catalogDe("German · male · natural, lighter and bright (~138 Hz)")).toBe("Deutsch · männlich · natürlich, eher hell und strahlend (~138 Hz)");
    expect(catalogDe("British English · male · the butler")).toBe("Britisches Englisch · männlich · der Butler");
    expect(catalogDe("German · male · high quality, the most natural German voice")).toBe("Deutsch · männlich · hohe Qualität, die natürlichste deutsche Stimme");
  });
  it("keeps what it does not know", () => {
    expect(catalogDe("Supertonic Max")).toBe("Supertonic Max");
  });
});
