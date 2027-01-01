'use client';

import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Database, Download, FileSpreadsheet, LoaderCircle, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  getImportTemplate,
  IMPORT_FIELDS,
  inferImportColumnMapping,
  mapSpreadsheetRows,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  decodeCsvBytes,
  normalizeImportRows,
  parseCsv,
  type ImportKind,
} from '@/lib/data-management';

type WorkbookSheet = { name: string; rows: unknown[][] };
type ImportResult = { imported: number; skipped_count: number; skipped: Array<{ row: number; reason: string }> };

function isEmptyRow(row: unknown[]) {
  return row.every((cell) => cell === null || cell === undefined || String(cell).trim() === '');
}

function downloadText(filename: string, text: string, contentType: string) {
  const url = URL.createObjectURL(new Blob([text], { type: contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function DataManagementClient() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ImportKind>('items');
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<WorkbookSheet[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const sheet = sheets[activeSheet];
  const headers = sheet?.rows[0]?.map((value, index) => {
    const text = value === null || value === undefined ? '' : String(value).trim();
    return text || `Column ${index + 1}`;
  }) ?? [];
  const dataRows = useMemo(
    () => sheet?.rows.slice(1).filter((row) => !isEmptyRow(row)) ?? [],
    [sheet],
  );
  const candidates = useMemo(
    () => mapSpreadsheetRows(kind, dataRows, mapping),
    [kind, dataRows, mapping],
  );
  const validation = useMemo(
    () => normalizeImportRows(kind, candidates),
    [kind, candidates],
  );

  const resetWorkbook = () => {
    setFileName('');
    setSheets([]);
    setActiveSheet(0);
    setMapping({});
    setResult(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const handleKindChange = (nextKind: ImportKind) => {
    if (nextKind === kind) return;
    setKind(nextKind);
    resetWorkbook();
  };

  const handleFile = async (file?: File) => {
    resetWorkbook();
    if (!file) return;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      toast.error('Choose a file smaller than 5 MB.');
      return;
    }

    setParsing(true);
    try {
      let parsedSheets: WorkbookSheet[];
      if (file.name.toLocaleLowerCase().endsWith('.csv')) {
        parsedSheets = [{ name: file.name, rows: parseCsv(decodeCsvBytes(await file.arrayBuffer())) }];
      } else if (file.name.toLocaleLowerCase().endsWith('.xlsx')) {
        const readXlsxFile = (await import('read-excel-file/browser')).default;
        const workbook = await readXlsxFile(file);
        parsedSheets = workbook.map(({ sheet: name, data }) => ({ name, rows: data }));
      } else {
        toast.error('Choose a .csv or .xlsx file.');
        return;
      }

      const usableSheets = parsedSheets.filter((parsed) => parsed.rows.length > 1);
      if (usableSheets.length === 0) {
        toast.error('The file has no header row and data rows.');
        return;
      }
      if (usableSheets.some((parsed) => parsed.rows.slice(1).filter((row) => !isEmptyRow(row)).length > MAX_IMPORT_ROWS)) {
        toast.error(`Import up to ${MAX_IMPORT_ROWS} rows at a time.`);
        return;
      }

      setFileName(file.name);
      setSheets(usableSheets);
      setActiveSheet(0);
      setMapping(inferImportColumnMapping(kind, usableSheets[0].rows[0].map((cell) => String(cell ?? ''))));
    } catch (error) {
      console.error('Could not read the selected import file:', error);
      toast.error(error instanceof Error ? error.message : 'Could not read this spreadsheet.');
    } finally {
      setParsing(false);
    }
  };

  const handleSheetChange = (index: number) => {
    setActiveSheet(index);
    const nextHeaders = sheets[index]?.rows[0]?.map((cell) => String(cell ?? '')) ?? [];
    setMapping(inferImportColumnMapping(kind, nextHeaders));
    setResult(null);
  };

  const handleImport = async () => {
    if (validation.errors.length > 0 || validation.rows.length === 0) return;
    setImporting(true);
    setResult(null);
    try {
      const response = await fetch('/api/data/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, rows: validation.rows }),
      });
      const body = await response.json();
      if (!response.ok) {
        const firstError = Array.isArray(body.errors) ? body.errors[0] : null;
        toast.error(firstError ? `Row ${firstError.row}: ${firstError.message}` : body.error ?? 'Import failed.');
        return;
      }

      const importedResult = body as ImportResult;
      setResult(importedResult);
      toast.success(`Imported ${importedResult.imported} ${kind === 'items' ? 'items' : 'parties'}.`);
    } catch (error) {
      console.error('Import request failed:', error);
      toast.error('Could not reach the server. No import was completed; check your connection and retry.');
    } finally {
      setImporting(false);
    }
  };

  const handleBackup = async () => {
    setExporting(true);
    try {
      const response = await fetch('/api/data/backup');
      if (!response.ok) {
        const body = await response.json();
        toast.error(body.error ?? 'Backup export failed.');
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? 'bill-business-backup.json';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('Business backup downloaded.');
    } catch (error) {
      console.error('Backup download failed:', error);
      toast.error('Could not reach the server. Check your connection and retry.');
    } finally {
      setExporting(false);
    }
  };

  const fieldOptions = IMPORT_FIELDS[kind];
  const mappedCount = validation.rows.length;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-primary" />
            Import items or parties
          </CardTitle>
          <CardDescription>
            Import master data and starting stock or balances from .csv or .xlsx. Existing matching records are skipped, never overwritten.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Data type
              <select
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                value={kind}
                onChange={(event) => handleKindChange(event.target.value as ImportKind)}
                disabled={parsing || importing}
              >
                <option value="items">Items and opening stock</option>
                <option value="parties">Parties and opening balances</option>
              </select>
            </label>
            <div className="flex flex-col gap-1.5 text-sm font-medium">
              Spreadsheet
              <Input
                ref={fileInput}
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(event) => void handleFile(event.target.files?.[0])}
                disabled={parsing || importing}
                aria-label="Choose a CSV or Excel spreadsheet"
              />
              <span className="text-xs font-normal text-muted-foreground">Maximum 5 MB and {MAX_IMPORT_ROWS} data rows.</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              type="button"
              onClick={() => downloadText(
                `bill-${kind}-import-template.csv`,
                `\uFEFF${getImportTemplate(kind)}`,
                'text/csv;charset=utf-8',
              )}
              disabled={parsing || importing}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Download CSV template
            </Button>
            {fileName && <span className="text-sm text-muted-foreground">{fileName}</span>}
            {parsing && <LoaderCircle className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Reading file" />}
          </div>

          {sheets.length > 1 && (
            <label className="flex max-w-sm flex-col gap-1.5 text-sm font-medium">
              Worksheet
              <select
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                value={activeSheet}
                onChange={(event) => handleSheetChange(Number(event.target.value))}
              >
                {sheets.map((entry, index) => <option key={`${entry.name}-${index}`} value={index}>{entry.name}</option>)}
              </select>
            </label>
          )}

          {sheet && (
            <div className="flex flex-col gap-4 rounded-lg border bg-muted/20 p-4">
              <div>
                <h3 className="text-sm font-semibold">Match spreadsheet columns</h3>
                <p className="mt-1 text-xs text-muted-foreground">We matched common headings automatically. Review the mapping before importing.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {fieldOptions.map((field) => (
                  <label key={field.key} className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">
                      {field.label}{field.required ? ' *' : ''}
                    </span>
                    <select
                      className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                      value={mapping[field.key] ?? ''}
                      onChange={(event) => {
                        setMapping((current) => ({
                          ...current,
                          [field.key]: event.target.value === '' ? null : Number(event.target.value),
                        }));
                        setResult(null);
                      }}
                    >
                      <option value="">Not mapped</option>
                      {headers.map((header, index) => {
                        const mappedElsewhere = Object.entries(mapping).some(([key, column]) => (
                          key !== field.key && column === index
                        ));
                        return (
                          <option key={`${header}-${index}`} value={index} disabled={mappedElsewhere}>
                            {header}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                ))}
              </div>
              <div className="rounded-md bg-background p-3 text-sm">
                <p className="font-medium">
                  {dataRows.length} spreadsheet row{dataRows.length === 1 ? '' : 's'} · {mappedCount} ready to import
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {kind === 'items'
                    ? 'Opening stock becomes both the item’s starting quantity and an opening-stock adjustment.'
                    : 'Opening balance is saved as the party’s current balance; historical invoices are not imported.'}
                </p>
              </div>

              {validation.errors.length > 0 && (
                <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                  <p className="font-medium text-destructive">
                    {validation.errors.length} row{validation.errors.length === 1 ? '' : 's'} need attention. Nothing will be imported until they are fixed.
                  </p>
                  <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-muted-foreground">
                    {validation.errors.slice(0, 20).map((error) => (
                      <li key={`${error.row}-${error.message}`}>Row {error.row}: {error.message}</li>
                    ))}
                    {validation.errors.length > 20 && <li>And {validation.errors.length - 20} more validation errors.</li>}
                  </ul>
                </div>
              )}

              {result && (
                <div role="status" className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                  <p className="font-medium">
                    Import complete: {result.imported} added, {result.skipped_count} duplicate{result.skipped_count === 1 ? '' : 's'} skipped.
                  </p>
                  {result.skipped.length > 0 && (
                    <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-muted-foreground">
                      {result.skipped.slice(0, 10).map((skipped) => (
                        <li key={`${skipped.row}-${skipped.reason}`}>Row {skipped.row}: {skipped.reason}</li>
                      ))}
                      {result.skipped.length > 10 && <li>And {result.skipped.length - 10} more duplicate rows.</li>}
                    </ul>
                  )}
                </div>
              )}

              <Button
                type="button"
                onClick={() => void handleImport()}
                disabled={importing || parsing || validation.errors.length > 0 || mappedCount === 0}
                className="w-full sm:w-fit"
              >
                {importing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {importing ? 'Importing…' : `Import ${mappedCount} ${kind === 'items' ? 'items' : 'parties'}`}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            One-click business backup
          </CardTitle>
          <CardDescription>
            Download a tenant-scoped JSON backup with active items, parties, invoices and line items, expenses, stock adjustments, and GST profile.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-3">
          <Button type="button" onClick={() => void handleBackup()} disabled={exporting}>
            {exporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {exporting ? 'Preparing backup…' : 'Download full business backup'}
          </Button>
          <p className="text-xs text-muted-foreground">
            The backup includes your active business records and invoice history. Soft-deleted records, team accounts, and authentication credentials are not included.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
