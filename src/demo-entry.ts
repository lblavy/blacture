import "./styles.css";
import { isDemoOrigin } from "./demo-origin";

async function openDemo() {
  if (!isDemoOrigin(new URL(location.href))) {
    document.body.textContent =
      "Cette adresse ne correspond pas au site de démonstration de Blacture.";
    return;
  }
  const { bootstrapDemo } = await import("./demo");
  await bootstrapDemo();
  await import("./main");
}

void openDemo().catch(() => {
  document.body.textContent =
    "La démo n’a pas pu démarrer. Vérifiez votre connexion et rechargez cette page.";
});
