import dns from "../../samples/dns-servfail.txt?raw";
import lb from "../../samples/lb-502.txt?raw";
import tls from "../../samples/tls-expired-cert.txt?raw";

export const SAMPLES = [
  { label: "Expired TLS cert", text: tls },
  { label: "DNS SERVFAIL", text: dns },
  { label: "LB 502s", text: lb }
];
