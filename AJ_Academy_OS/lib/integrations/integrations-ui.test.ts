import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function read(relativePath: string) {
  return readFileSync(join(root, relativePath), "utf8");
}

describe("Integrations dashboard UI", () => {
  test("dashboard cards stay compact and configuration opens in a drawer", () => {
    const workbench = read("components/integrations/IntegrationsWorkbench.tsx");
    const cards = read("components/integrations/IntegrationCard.tsx");
    const catalog = read("components/integrations/integrationUi.ts");
    assert.match(workbench, /Search integrations/);
    assert.match(catalog, /Not Connected/);
    assert.match(workbench, /Advanced Settings/);
    assert.match(workbench, /Activity History/);
    assert.match(workbench, /IntegrationDrawer/);
    assert.doesNotMatch(workbench, /AiProvidersPanel[\s\S]*openProvider === row.provider/);
    assert.doesNotMatch(cards, /Save Configuration|API key|Fetch \/ Refresh/);
    assert.match(catalog, /linkedin/);
    assert.match(catalog, /social_media/);
    assert.match(catalog, /Planned/);
  });

  test("AI configuration shows one selected provider and does not fetch models on page load", () => {
    const panel = read("components/integrations/AiProvidersPanel.tsx");
    const workbench = read("components/integrations/IntegrationsWorkbench.tsx");
    assert.match(panel, /AI_PROVIDER_DROPDOWN_ORDER/);
    assert.match(panel, /Fetch \/ Refresh Models/);
    assert.match(panel, /Set as Default Provider/);
    assert.doesNotMatch(panel, /AI_PROVIDER_IDS\.map\(\(provider\) => \{[\s\S]*API key/);
    assert.doesNotMatch(workbench, /config\/models/);
    assert.doesNotMatch(panel, /useEffect/);
    assert.match(panel, /models_cache/);
    assert.match(panel, /type="password"/);
    assert.doesNotMatch(panel, /sk-|api_key_plain|ciphertext/);
  });

  test("planned integrations cannot be connected and secrets stay masked", () => {
    const card = read("components/integrations/IntegrationCard.tsx");
    const form = read("components/integrations/ProviderConfigForm.tsx");
    assert.match(card, /Planned/);
    assert.match(card, /disabled=\{!definition\.implemented\}/);
    assert.match(form, /Saved \$\{mask\}/);
    assert.match(form, /type="password"/);
    assert.match(form, /not available yet/);
  });
});
