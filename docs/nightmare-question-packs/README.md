# Nightmare — NEET Biology question-pack inventory

This is a **data-only preparation PR**. Nightmare is not yet ready, so this change does not integrate with the app, alter REGAIN, change app protection, or add runtime behavior.

## Purpose

Track the supplied merged NEET Biology PYQ collection and prepare a stable chapter manifest for a later question-pack import. The source file is retained by the project owner; this repository change does not republish the compiled question text, answer explanations, or question ordering.

## Source inspection status

- 27 chapter sections were detected in the supplied merged text collection.
- The source introduction lists 32 chapters.
- 5 listed chapters do not currently have their own detected section.
- The source includes year labels, options, answer keys, and explanations. These still need a separate validation/import pass before any structured pack is considered ready.
- No question text is included in this PR.

## Detected chapter sections

1. Human Reproduction
2. The Living World
3. Anatomy of Flowering Plants
4. Structural Organisation in Animals
5. Biomolecules
6. Cell Cycle and Cell Division
7. Photosynthesis in Higher Plants
8. Respiration in Plants
9. Plant Growth and Development
10. Breathing and Exchange of Gases
11. Body Fluids and Circulation
12. Locomotion and Movement
13. Neural Control and Coordination
14. Reproductive Health
15. Microbes in Human Welfare
16. Biotechnology and Its Applications
17. Organisms and Populations
18. Ecosystem
19. Biodiversity and Conservation
20. Biological Classification
21. Plant Kingdom
22. Human Health and Disease
23. Evolution
24. Animal Kingdom
25. Morphology of Flowering Plants
26. Cell: The Unit of Life
27. Molecular Basis of Inheritance

## Missing chapters — required before the collection can be marked complete

- Excretory Products and Their Elimination
- Chemical Coordination and Integration
- Principles of Inheritance and Variation
- Biotechnology: Principles and Processes
- Sexual Reproduction in Flowering Plants

## Planned pack layout

The later import should use versioned, data-only JSON packs, separated by chapter or sensible subject group. Each question record must have a stable unique ID, source/year metadata where available, question type, options where applicable, answer key, explanation, and validation status.

Do not fabricate missing source questions. Do not mark a chapter complete until its source material has been supplied and checked.

## Integration boundary

- Keep this work independent from the unfinished Nightmare app.
- Do not modify REGAIN or any existing app.
- Do not add app UI, native Android enforcement, question rendering, or Shytstore runtime wiring in this PR.
- When Nightmare is ready, a separate integration PR can consume the reviewed data packs and connect them through the agreed pack-update mechanism.

## Follow-up checklist

- [ ] Obtain the five missing chapter sections.
- [ ] Confirm source/licensing permissions for any question text intended for redistribution.
- [ ] Parse and validate the supplied questions into the agreed Nightmare JSON schema.
- [ ] Check question IDs, answer keys, option counts, explanations, and year metadata.
- [ ] Add automated schema validation.
- [ ] Integrate the approved packs with Nightmare in a separate PR after the app is ready.
