// Mind Your Own Traffic saved numeral treatment, 6 November 2026. Presentation only.
export const numberLook={"font": "geometric", "weight": 1.35, "inside": 1.25, "contour": 1.5, "border": 1.25, "motion": 1};
export const numberFinish={"style": "round", "size": 1.3, "contrast": 0};

// The particle switch chooses the living simulation even for a saved solid
// font. The font preference is retained for the original 2D/solid treatment.
export const centreRenderStyle=visuals=>visuals.sceneMode==='3d'&&visuals.particlesCentre?'grains':visuals.centreStyle;

// Circle readout only; retain the separate motion experiment's original look.
export const readableNumberLook={...numberLook,inside:1.65,contour:2.1,border:.15,motion:.5};
