# Organizations and their roles

Who decides what about amateur radio frequencies in Norway.

There are two separate chains. The **legal chain** decides who may transmit, where, and with how much power. The **voluntary chain** decides how amateurs share the bands they have been given. Only the legal chain is binding.

| Organization | Chain | What it produces | Binding in Norway? |
|---|---|---|---|
| ITU | Legal | Radio Regulations: international allocations per service | On states, not directly on amateurs |
| CEPT / ECO | Legal | European Common Allocation table, amateur licence recommendations | No; Nkom chooses what to implement |
| Digitaliserings- og forvaltningsdepartementet | Legal | Ekomloven and the delegation of authority to Nkom | Yes |
| Nkom | Legal | The amateur regulation, the national allocation table, licences and call signs | Yes |
| IARU (Region 1) | Voluntary | Band plans, VHF Handbook | No; guidance |
| NRRL | Voluntary | Norwegian band plans and channel plans, repeater coordination | No; guidance |

## Legal chain

### ITU – International Telecommunication Union

The UN agency for telecommunications. Its Radio Regulations are an international treaty that allocates every frequency band to one or more radio services, each with primary or secondary status. They are revised at World Radiocommunication Conferences (WRC).

- This is where the amateur and amateur-satellite allocations originate, for example the 5351.5–5366.5 kHz allocation from WRC-15.
- The world is divided into three regions; Norway is in Region 1.
- The numbered footnotes in Nkom's allocation table (5.xx) are ITU footnotes.

### CEPT – European Conference of Postal and Telecommunications Administrations

The cooperation body of European telecom administrations, including Nkom. It harmonises ITU's allocations for Europe in the European Common Allocation (ECA) table. Its office, ECO, runs the frequency information system EFIS, which links to each country's national table.

- The ECAxx footnotes in Nkom's allocation table come from the ECA table.
- CEPT also issues the amateur licence recommendations: T/R 61-01 on operating abroad, and HAREC, the harmonised exam certificate. Norway's full licence is "HAREC klasse A".

### Digitaliserings- og forvaltningsdepartementet

The ministry responsible for electronic communications. It owns ekomloven (lov 13. desember 2024 nr. 76) and has delegated the authority to regulate amateur radio to Nkom (forskrift 20. desember 2024 nr. 3413).

Two sections of [ekomloven](https://lovdata.no/dokument/NL/lov/2024-12-13-76) carry everything on this site:

- **§ 11-1** requires a national frequency plan, set within the international agreements Norway has joined. This is the legal basis of the allocation table Nkom publishes.
- **§ 11-2** says frequencies shall not be taken into use without permission. The amateur regulation and fribruksforskriften are both issued under § 11-2 and are the permissions: one for licensed amateurs, one for anyone. Any other use needs an individual frequency licence.

### Nkom – Nasjonal kommunikasjonsmyndighet

The Norwegian regulator. It decides what actually applies in Norway.

- **Writes the regulation.** [Forskrift om radioamatørvirksomhet](https://lovdata.no/dokument/SF/forskrift/2026-03-23-465) (FOR-2026-03-23-465) lists the bands, status, power and bandwidth limits for the full and limited licence. This is the source of truth for transmit rights.
- **Maintains the national allocation table** in [Frekvensportalen](https://frekvens.nkom.no/#/main), covering all radio services. It shows who else is in each band; it does not by itself authorise amateur transmission.
- **Writes the general authorisations.** [Fribruksforskriften](https://lovdata.no/dokument/SF/forskrift/2012-01-19-77) (FOR-2012-01-19-77) lets anyone use approved equipment on listed frequencies without an individual licence: short-range devices, wireless networks, PMR 446, CB and so on, each with its own power limit and conditions. It is a separate track from amateur radio. Inside the amateur bands both apply side by side, and an amateur licence does not raise the limits for licence-exempt equipment.
- **Issues licences and call signs** after an exam it approves (§ 4).
- **Enforces the rules**, with fines and licence revocation (§ 10).

Nkom follows ITU and CEPT but makes national choices: the 5260–5410 kHz band is wider than the ITU allocation, and the regulation opens only 432–438 MHz of the European 430–440 MHz amateur band.

## Voluntary chain

### IARU – International Amateur Radio Union

The international federation of national amateur radio societies. It is not a regulator. It is organised in three regions matching ITU's; Region 1 covers Europe, Africa, the Middle East and northern Asia.

- **Writes the band plans**: which segments are for CW, narrow-band modes, phone, beacons, satellites and repeaters. The [HF plan](https://www.iaru-r1.org/reference/band-plans/) and the VHF-and-up plans are agreed at Region 1 conferences.
- **Represents amateurs** towards ITU and CEPT when allocations are negotiated.
- **Coordinates** beacons and contest rules across countries.

### NRRL – Norsk Radio Relæ Liga

The Norwegian amateur radio society and Norway's member of IARU.

- **Publishes the Norwegian band plans.** Per its [band plan page](https://nrrl.no/tema/bandplaner/), Norway follows the Region 1 plan with some national adaptations, such as the 69.9–70.0 MHz national segment and the 2 MHz repeater split on 70 cm.
- **Publishes its own channel plans** for hotspots and crossband.
- **Coordinates repeaters.** Crossband use must be coordinated with NRRL's Repeater Manager.
- **Represents Norwegian amateurs** towards Nkom and within IARU.

## Where the chains meet

- **Upwards:** IARU and NRRL influence the regulators through lobbying and consultations, but the regulators decide.
- **Downwards:** § 7 of the regulation says transmissions "bør være i samsvar med nasjonale og internasjonale retningslinjer og båndplaner utarbeidet av radioamatørenes interesseorganisasjoner". The band plans are officially recognised, but "bør" is "should", not "shall".

## When sources disagree

1. The regulation (Nkom) wins on what is legal.
2. Nkom's allocation table describes the other services in a band; where it differs from the regulation on amateur use, the regulation applies. The table is the plan required by ekomloven § 11-1; the regulation is the permission required by § 11-2, and it is the permission that decides whether you may transmit. Neither document states how to resolve a difference, so this ordering is inferred.
3. NRRL's plan takes priority over IARU's where they differ, as the national adaptation. Neither can widen what the regulation allows.

4. Fribruksforskriften does not compete with any of the above. It answers a different question: what may be used without a licence.

The known disagreements are listed in [`data/README.md`](../data/README.md).
