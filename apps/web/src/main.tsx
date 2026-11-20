import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing");
createRoot(root).render(
  <main>
    <h1>Clinic Inventory</h1>
  </main>,
);
