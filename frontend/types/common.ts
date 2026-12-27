export type ID = string;

export interface Option {
  value: string;
  label: string;
}

export interface ApiState {
  isLoading: boolean;
  error: string | null;
}

export interface PaginationState {
  page: number;
  pageSize: number;
  total: number;
}
