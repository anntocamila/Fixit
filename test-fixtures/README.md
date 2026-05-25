# Test Fixtures

This folder should contain REAL components from your project, not generated samples.

## What to put here

Copy from your actual project:

1. **tailwind.config.ts** (or .js) — your real Tailwind config with your design tokens
2. **components/** — real .tsx component files you want to test against
   - Hero sections, buttons, cards, navigation, etc.
   - Include components with varying complexity (simple single-element, nested, conditional rendering)
3. **package.json** — (optional) so the token scanner can resolve any Tailwind presets

## Structure example

```
test-fixtures/
├── tailwind.config.ts      # Your real Tailwind config
├── package.json             # Optional, for preset resolution
└── components/
    ├── HeroSection.tsx
    ├── Button.tsx
    ├── PricingCard.tsx
    ├── NavBar.tsx
    └── Footer.tsx
```

## Why real code?

The spike measures hit-rate on LLM-generated edits. Testing against clean, 
purpose-built fixtures would inflate the results. Real components have the 
messiness (shared tokens, conditional classes, nested elements) that the 
tool must handle in production.
