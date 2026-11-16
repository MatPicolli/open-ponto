// Ícones de cabeçalho (32px) das telas de cadastros2 — desenhos próprios (lucide), sem imagens do sistema antigo.
import {
  Building2, CalendarClock, CalendarDays, Cpu, Download, FileText, FolderTree, KeyRound, LifeBuoy, ListChecks, MessageSquare, Monitor,
  ScrollText, Scale, Siren, Upload, UserCheck, Users,
} from "lucide-react";

const i = (I: typeof Users, cor: string) => () => <I size={30} color={cor} />;

export const IconeFuncionarios = i(Users, "#d08a1e");
export const IconeEmpresa = i(Building2, "#2a6fb5");
export const IconeEstruturas = i(FolderTree, "#3b8a3b");
export const IconeFeriados = i(CalendarDays, "#c58b1b");
export const IconeSirene = i(Siren, "#6b6e7c");
export const IconeUsuarios = i(KeyRound, "#e0a800");
export const IconeMenus = i(ListChecks, "#5a7394");
export const IconeLogs = i(ScrollText, "#6b6e7c");
export const IconeEquipamento = i(Monitor, "#2e7d4f");
export const IconeFuncoesEquip = i(Cpu, "#3a3a3a");
export const IconeMensagens = i(MessageSquare, "#1f6fc5");
export const IconeAgenda = i(CalendarClock, "#3c6fb1");
export const IconeVisualizar = i(UserCheck, "#2e9b2e");
export const IconeExportar = i(Download, "#6b6e7c");
export const IconeImportar = i(Upload, "#c58b1b");
export const IconeSobre = i(FileText, "#2a6fb5");
export const IconeLicenca = i(Scale, "#5a7394");
export const IconeSuporte = i(LifeBuoy, "#c0392b");
