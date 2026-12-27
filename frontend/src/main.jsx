import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import Hampi from "./hampi/Hampi.jsx";
import "./styles.css";

// Two walks, one site: /hampi is the outdoor Hampi walk, everything else is The Met.
const isHampi = import.meta.env.VITE_STANDALONE === "1" || /^\/hampi\/?$/.test(window.location.pathname);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isHampi ? <Hampi /> : <App />}
  </React.StrictMode>
);
