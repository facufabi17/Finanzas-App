import type { CategoryNature, FlowType } from "@/types/finance";

export interface DefaultSubcategorySeed {
  slug: string;
  name: string;
}

export interface DefaultCategorySeed {
  slug: string;
  name: string;
  flow_type: FlowType;
  nature: CategoryNature;
  color: string;
  icon: string;
  sort_order: number;
  subcategories: DefaultSubcategorySeed[];
}

// Árbol completo de 11 categorías principales y sus subcategorías (estilo Wallet by BudgetBakers adaptado a Argentina)
export const DEFAULT_CATEGORY_TREE: DefaultCategorySeed[] = [
  {
    slug: "cat-comida",
    name: "Comida y bebidas",
    flow_type: "expense",
    nature: "need",
    color: "#F97316",
    icon: "Utensils",
    sort_order: 1,
    subcategories: [
      { slug: "sub-comida-bar", name: "Bar, cafetería" },
      { slug: "sub-comida-comestibles", name: "Comestibles" },
      { slug: "sub-comida-restaurante", name: "Restaurante, comida rápida" },
    ],
  },
  {
    slug: "cat-compras",
    name: "Compras",
    flow_type: "expense",
    nature: "want",
    color: "#38BDF8",
    icon: "ShoppingBag",
    sort_order: 2,
    subcategories: [
      { slug: "sub-compras-drogueria", name: "Droguería, farmacia" },
      { slug: "sub-compras-electronica", name: "Electrónica, accesorios" },
      { slug: "sub-compras-hogar", name: "Hogar, jardín" },
      { slug: "sub-compras-joyeria", name: "Joyería, accesorios" },
      { slug: "sub-compras-mascotas", name: "Mascotas, animales" },
      { slug: "sub-compras-ninos", name: "Niños" },
      { slug: "sub-compras-papeleria", name: "Papelería, herramientas" },
      { slug: "sub-compras-regalos", name: "Regalos, alegrías" },
      { slug: "sub-compras-ropa", name: "Ropa y calzado" },
      { slug: "sub-compras-tiempo-libre", name: "Tiempo libre" },
    ],
  },
  {
    slug: "cat-vivienda",
    name: "Vivienda",
    flow_type: "expense",
    nature: "must",
    color: "#F59E0B",
    icon: "Home",
    sort_order: 3,
    subcategories: [
      { slug: "sub-vivienda-alquiler", name: "Alquiler" },
      { slug: "sub-vivienda-energia", name: "Energía, servicios públicos" },
      { slug: "sub-vivienda-hipoteca", name: "Hipoteca" },
      { slug: "sub-vivienda-mantenimiento", name: "Mantenimiento, reparaciones" },
      { slug: "sub-vivienda-seguro", name: "Seguro de propiedad" },
      { slug: "sub-vivienda-servicios", name: "Servicios" },
    ],
  },
  {
    slug: "cat-transporte",
    name: "Transporte",
    flow_type: "expense",
    nature: "need",
    color: "#64748B",
    icon: "Bus",
    sort_order: 4,
    subcategories: [
      { slug: "sub-transporte-larga", name: "Larga distancia" },
      { slug: "sub-transporte-taxi", name: "Taxi" },
      { slug: "sub-transporte-publico", name: "Transporte público" },
      { slug: "sub-transporte-negocios", name: "Viajes de negocios" },
    ],
  },
  {
    slug: "cat-vehiculo",
    name: "Vehículo",
    flow_type: "expense",
    nature: "need",
    color: "#9333EA",
    icon: "Car",
    sort_order: 5,
    subcategories: [
      { slug: "sub-vehiculo-alquileres", name: "Alquileres" },
      { slug: "sub-vehiculo-combustible", name: "Combustible" },
      { slug: "sub-vehiculo-estacionamiento", name: "Estacionamiento" },
      { slug: "sub-vehiculo-leasing", name: "Leasing" },
      { slug: "sub-vehiculo-mantenimiento", name: "Mantenimiento de vehículos" },
      { slug: "sub-vehiculo-seguro", name: "Seguro de vehículo" },
    ],
  },
  {
    slug: "cat-vida",
    name: "Vida y entretenimiento",
    flow_type: "expense",
    nature: "want",
    color: "#22C55E",
    icon: "User",
    sort_order: 6,
    subcategories: [
      { slug: "sub-vida-alcohol", name: "Alcohol, tabaco" },
      { slug: "sub-vida-bienestar", name: "Bienestar, belleza" },
      { slug: "sub-vida-caridad", name: "Caridad, donaciones" },
      { slug: "sub-vida-salud", name: "Cuidado de salud, doctor" },
      { slug: "sub-vida-cultura", name: "Cultura, eventos deportivos" },
      { slug: "sub-vida-deporte", name: "Deporte activo, fitness" },
      { slug: "sub-vida-educacion", name: "Educación, desarrollo personal" },
      { slug: "sub-vida-eventos", name: "Eventos de la vida" },
      { slug: "sub-vida-libros", name: "Libros, audio, suscripciones" },
      { slug: "sub-vida-loteria", name: "Lotería, apuestas" },
      { slug: "sub-vida-pasatiempos", name: "Pasatiempos" },
      { slug: "sub-vida-streaming", name: "TV, Streaming" },
      { slug: "sub-vida-vacaciones", name: "Vacaciones, viajes, hoteles" },
    ],
  },
  {
    slug: "cat-comunicacion",
    name: "Comunicación, PC",
    flow_type: "expense",
    nature: "need",
    color: "#2563EB",
    icon: "Monitor",
    sort_order: 7,
    subcategories: [
      { slug: "sub-com-internet", name: "Internet" },
      { slug: "sub-com-postales", name: "Servicios postales" },
      { slug: "sub-com-software", name: "Software, apps, juegos" },
      { slug: "sub-com-telefono", name: "Teléfono, móvil" },
    ],
  },
  {
    slug: "cat-financieros",
    name: "Gastos financieros",
    flow_type: "expense",
    nature: "must",
    color: "#0D9488",
    icon: "Coins",
    sort_order: 8,
    subcategories: [
      { slug: "sub-fin-asesoramiento", name: "Asesoramiento" },
      { slug: "sub-fin-cargos", name: "Cargos, comisiones" },
      { slug: "sub-fin-impuestos", name: "Impuestos" },
      { slug: "sub-fin-multas", name: "Multas" },
      { slug: "sub-fin-pension", name: "Pensión alimenticia" },
      { slug: "sub-fin-prestamos", name: "Préstamos, intereses" },
      { slug: "sub-fin-seguros", name: "Seguros" },
    ],
  },
  {
    slug: "cat-inversiones",
    name: "Inversiones",
    flow_type: "both",
    nature: "want",
    color: "#EC4899",
    icon: "TrendingUp",
    sort_order: 9,
    subcategories: [
      { slug: "sub-inv-ahorros", name: "Ahorros" },
      { slug: "sub-inv-bienes", name: "Bienes raíces" },
      { slug: "sub-inv-colecciones", name: "Colecciones" },
      { slug: "sub-inv-financieras", name: "Inversiones financieras" },
      { slug: "sub-inv-vehiculos", name: "Vehículos, bienes muebles" },
    ],
  },
  {
    slug: "cat-ingreso",
    name: "Ingreso",
    flow_type: "income",
    nature: "need",
    color: "#EAB308",
    icon: "CircleDollarSign",
    sort_order: 10,
    subcategories: [
      { slug: "sub-ing-salario", name: "Salario, facturas" },
      { slug: "sub-ing-becas", name: "Becas y asignaciones" },
      { slug: "sub-ing-cheques", name: "Cheques, cupones, vale de comida" },
      { slug: "sub-ing-cuotas", name: "Cuotas y subvenciones" },
      { slug: "sub-ing-alquiler", name: "Ingresos por alquiler" },
      { slug: "sub-ing-intereses", name: "Intereses, dividendos" },
      { slug: "sub-ing-loteria", name: "Lotería, apuestas" },
      { slug: "sub-ing-pension", name: "Pensión alimenticia" },
      { slug: "sub-ing-reembolsos", name: "Reembolsos y devoluciones" },
      { slug: "sub-ing-regalos", name: "Regalos recibidos" },
      { slug: "sub-ing-ventas", name: "Ventas" },
    ],
  },
  {
    slug: "cat-otros",
    name: "Otros",
    flow_type: "both",
    nature: "want",
    color: "#71717A",
    icon: "MoreHorizontal",
    sort_order: 11,
    subcategories: [
      { slug: "sub-otros-faltante", name: "Faltante" },
      { slug: "sub-otros-prestamos", name: "Préstamos a terceros / Familia" },
    ],
  },
];

// Lista de íconos Lucide disponibles para elegir al crear o editar categorías
export const CATEGORY_ICON_OPTIONS = [
  { value: "Utensils", label: "Comida (Utensils)" },
  { value: "ShoppingBag", label: "Compras (ShoppingBag)" },
  { value: "Home", label: "Vivienda (Home)" },
  { value: "Bus", label: "Transporte (Bus)" },
  { value: "Car", label: "Vehículo (Car)" },
  { value: "User", label: "Vida y ocio (User)" },
  { value: "Monitor", label: "Comunicación / PC (Monitor)" },
  { value: "Coins", label: "Financieros (Coins)" },
  { value: "TrendingUp", label: "Inversiones (TrendingUp)" },
  { value: "CircleDollarSign", label: "Ingreso (CircleDollarSign)" },
  { value: "MoreHorizontal", label: "Otros (MoreHorizontal)" },
  { value: "HeartPulse", label: "Salud (HeartPulse)" },
  { value: "GraduationCap", label: "Educación (GraduationCap)" },
  { value: "PawPrint", label: "Mascotas (PawPrint)" },
  { value: "Sparkles", label: "Entretenimiento (Sparkles)" },
  { value: "Tag", label: "Etiqueta (Tag)" },
];
