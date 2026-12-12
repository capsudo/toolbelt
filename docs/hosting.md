# Hosting

> Reference baseline: agent on hermes cloud — 2 vCPU, 2 GB RAM, 6 GB disk.

| Provider&nbsp;/&nbsp;Plan | Price/mo | vCPU | RAM | SSD | Bandwidth | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **VPS&nbsp;(self‑managed)** | | | | | | |
| Hetzner&nbsp;CX23 | 5.99&nbsp;€<sup>†</sup> | 2 | 4&nbsp;GB | 40&nbsp;GB | — | |
| ~~OVH&nbsp;VPS‑1~~ | 4.57&nbsp;€<sup>†</sup> | 2 | 4&nbsp;GB | 40&nbsp;GB | — | Unavailable |
| Scaleway&nbsp;VPS‑START‑2‑XS | 4.99&nbsp;€<sup>†</sup> | 1 | 1&nbsp;GB | 20&nbsp;GB | 200&nbsp;Mbps | |
| ~~Scaleway&nbsp;Stardust1‑S~~ | — | — | — | — | — | Discontinued |
| Hostinger&nbsp;KVM&nbsp;1 | 5.49&nbsp;€<sup>†</sup> | — | — | — | — | 24‑month commitment |
| IONOS&nbsp;VPS&nbsp;S+ | 5&nbsp;€<sup>†</sup> | — | — | — | — | Shady (2&nbsp;€<sup>†</sup> promo for 3&nbsp;mo only) |
| Infomaniak&nbsp;VPS&nbsp;Lite | 2.70&nbsp;€<sup>†</sup> | 1 | 2&nbsp;GB | 20&nbsp;GB | — | 1‑year commitment |
| Netcup&nbsp;VPS&nbsp;pico&nbsp;G11.5s | 2.22&nbsp;€<sup>‡</sup> | 1 | 1&nbsp;GB | 30&nbsp;GB | — | 1‑year commitment |
| **Netcup&nbsp;VPS&nbsp;nano&nbsp;G11.5s** | **3.72&nbsp;€**<sup>‡</sup> | 2 | 2&nbsp;GB | 60&nbsp;GB | 1&nbsp;Gbps | 6‑month commitment |
| hosting.de&nbsp;Small | 4.90&nbsp;€<sup>†</sup> | 2 | 2&nbsp;GB | 40&nbsp;GB | — | |
| **VPS&nbsp;—&nbsp;nested&nbsp;KVM&nbsp;(self‑managed)** | | | | | | |
| [SKRIME&nbsp;RYZEN&nbsp;4G](https://skrime.eu/server/order) | 6.99&nbsp;€<sup>‡</sup> | 2<sup>[1]</sup> | 4&nbsp;GB | 50&nbsp;GB | 10&nbsp;Gbps | Confirm nested KVM with support |
| [CloudBlast&nbsp;VMA21](https://www.cloudblast.io/pricing) | 4.80&nbsp;€<sup>†</sup> | 2<sup>[2]</sup> | 4&nbsp;GB | 30&nbsp;GB | 10&nbsp;Gbps | |
| **Managed&nbsp;containers** | | | | | | |
| Railway | 21&nbsp;$ | — | 2&nbsp;GB | — | — | |
| Northflank&nbsp;(free) | 0&nbsp;$ | 0.2 | 512&nbsp;MiB | 6&nbsp;GB | — | Too slow, unusable |
| Northflank&nbsp;(pay‑per‑use) | ≥&nbsp;36&nbsp;$ | 2 | 2&nbsp;GB | 5&nbsp;GB | — | |
| Sliplane&nbsp;Base | 17.80&nbsp;€ | 2 | 2&nbsp;GB | 20&nbsp;GB | — | |
| Render | — | — | — | — | — | |
| Fly.io&nbsp;shared‑cpu‑2x | 6–15&nbsp;$<sup>[3]</sup> | 2 | 2&nbsp;GB | 10&nbsp;GB | — | Auto‑sleeps on idle traffic; unsuitable for long‑running agents |
| ~~DockerDeploy&nbsp;S~~ | 4.20&nbsp;$ | 1 | 2&nbsp;GB | 10&nbsp;GB | 1&nbsp;Tbps | Discontinued; Fly.io recommended instead |
| AWS&nbsp;Lightsail | — | — | — | — | — | No persistent storage |
| hostim.dev&nbsp;sa‑2‑2 | 5.50&nbsp;€<sup>†</sup> | 2 | 2&nbsp;GB | 5&nbsp;GB | — | |

*<sup>†</sup> excl. VAT (HT) · <sup>‡</sup> incl. VAT (TTC)*

[1] AMD Ryzen 5900X/5950X.<br/>
[2] AMD EPYC 7C13.<br/>
[3] $6/mo for 8 h/day, $15/mo for 24 h/day.

> [!TIP]
> Disabling IPv4 can lower VPS cost — see [r/selfhosted IPv6 discussion](https://www.reddit.com/r/selfhosted/comments/1q0a63q/what_is_a_cheap_vps_with_servers_in_europe_good/).
