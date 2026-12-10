import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip
} from '@mantine/core'
import { IconAlertTriangle, IconFileSpreadsheet, IconRefresh, IconSearch, IconTrash } from '@tabler/icons-react'
import { useCallback, useEffect, useState } from 'react'
import type { Contact, ImportMapping, ImportPreview } from '@shared/types'
import { api } from '../api'
import { STATUS_LABEL, attempt, notifyOk } from '../util'

export function Contacts() {
  const [rows, setRows] = useState<Contact[]>([])
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [classe, setClasse] = useState<string | null>(null)
  const [classes, setClasses] = useState<string[]>([])
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [toDelete, setToDelete] = useState<Contact | null>(null)

  const load = useCallback(async () => {
    const [r, cl] = await Promise.all([
      api['contacts:list']({ search, classe: classe ?? undefined }),
      api['contacts:classes']()
    ])
    setRows(r.rows)
    setTotal(r.total)
    setClasses(cl)
  }, [search, classe])

  useEffect(() => {
    const t = setTimeout(() => void load(), 200)
    return () => clearTimeout(t)
  }, [load])

  const pick = async () => {
    const p = await attempt(() => api['import:pick']())
    if (p) setPreview(p)
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Contacts</Title>
        <Button leftSection={<IconFileSpreadsheet size={18} />} onClick={pick}>
          Importer un fichier Excel
        </Button>
      </Group>

      <Group>
        <TextInput
          placeholder="Rechercher un nom ou une adresse"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          w={320}
        />
        <Select
          placeholder="Toutes les classes"
          data={classes}
          value={classe}
          onChange={setClasse}
          clearable
          searchable
          w={200}
        />
        <Text c="dimmed" size="sm">
          {total} contact(s){total > rows.length ? `, ${rows.length} affichés` : ''}
        </Text>
      </Group>

      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Nom</Table.Th>
            <Table.Th>Prénom</Table.Th>
            <Table.Th>E-mail</Table.Th>
            <Table.Th>Classe</Table.Th>
            <Table.Th>État</Table.Th>
            <Table.Th>Désinscrit de</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((c) => (
            <Table.Tr key={c.id}>
              <Table.Td>{c.lastName}</Table.Td>
              <Table.Td>{c.firstName}</Table.Td>
              <Table.Td>{c.email}</Table.Td>
              <Table.Td>{c.classe}</Table.Td>
              <Table.Td>
                <Badge variant="light" color={STATUS_LABEL[c.status].color}>
                  {c.status === 'rebond' ? 'Adresse bloquée' : 'Actif'}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{c.unsubscribedFrom.join(', ') || '—'}</Text>
              </Table.Td>
              <Table.Td>
                <Group gap={4} justify="flex-end" wrap="nowrap">
                  {c.status === 'rebond' && (
                    <Tooltip label="Débloquer l'adresse (si elle a été corrigée)">
                      <ActionIcon
                        variant="subtle"
                        onClick={async () => {
                          await attempt(() => api['contacts:reactivate'](c.id))
                          void load()
                        }}
                      >
                        <IconRefresh size={16} />
                      </ActionIcon>
                    </Tooltip>
                  )}
                  <Tooltip label="Effacer définitivement">
                    <ActionIcon variant="subtle" color="red" onClick={() => setToDelete(c)}>
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {rows.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Aucun contact. Importez un fichier Excel avec au moins une colonne d'adresses e-mail.
        </Text>
      )}

      <Modal opened={toDelete !== null} onClose={() => setToDelete(null)} title="Effacer ce contact ?">
        <Stack>
          <Text>
            {toDelete?.firstName} {toDelete?.lastName} ({toDelete?.email}) sera effacé définitivement, ainsi que son
            adresse dans l'historique des envois. Le journal gardera seulement la trace de l'effacement.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setToDelete(null)}>
              Annuler
            </Button>
            <Button
              color="red"
              onClick={async () => {
                if (toDelete) await attempt(() => api['contacts:remove'](toDelete.id))
                setToDelete(null)
                void load()
              }}
            >
              Effacer
            </Button>
          </Group>
        </Stack>
      </Modal>

      {preview && (
        <ImportModal
          preview={preview}
          onClose={async (imported) => {
            if (!imported) await api['import:cancel'](preview.token)
            setPreview(null)
            void load()
          }}
        />
      )}
    </Stack>
  )
}

function ImportModal({ preview, onClose }: { preview: ImportPreview; onClose: (imported: boolean) => void }) {
  const [mapping, setMapping] = useState<ImportMapping>(preview.guess)
  const [busy, setBusy] = useState(false)
  const allowed = preview.headers.filter((h) => !preview.sensitive.includes(h))

  const field = (key: keyof ImportMapping, label: string, required = false) => (
    <Select
      label={label}
      withAsterisk={required}
      placeholder={required ? 'Choisir la colonne' : '(ne pas importer)'}
      data={allowed}
      value={mapping[key]}
      onChange={(v) => setMapping({ ...mapping, [key]: v })}
      clearable={!required}
    />
  )

  const run = async () => {
    setBusy(true)
    const r = await attempt(() => api['import:run'](preview.token, mapping))
    setBusy(false)
    if (r) {
      notifyOk(
        `Import terminé : ${r.added} ajouté(s), ${r.updated} mis à jour, ${r.invalid} adresse(s) invalide(s) ignorée(s), ${r.duplicatesInFile} doublon(s) dans le fichier.`
      )
      onClose(true)
    }
  }

  return (
    <Modal opened onClose={() => onClose(false)} title={`Importer « ${preview.fileName} »`} size="xl">
      <Stack>
        <Text size="sm">
          {preview.rowCount} ligne(s) trouvée(s). Indiquez quelle colonne correspond à quoi. Si une adresse existe
          déjà, le contact est mis à jour.
        </Text>
        {preview.sensitive.length > 0 && (
          <Alert color="orange" icon={<IconAlertTriangle />} title="Colonnes écartées">
            Ces colonnes ressemblent à des données sensibles et ne seront pas importées :{' '}
            <b>{preview.sensitive.join(', ')}</b>. Le logiciel n'a besoin que du nom, du prénom, de la classe et de
            l'adresse e-mail.
          </Alert>
        )}
        <Group grow>
          {field('email', 'Adresse e-mail', true)}
          {field('lastName', 'Nom')}
          {field('firstName', 'Prénom')}
          {field('classe', 'Classe')}
        </Group>
        <Text size="sm" fw={500}>
          Aperçu des premières lignes
        </Text>
        <Table withTableBorder fz="xs">
          <Table.Thead>
            <Table.Tr>
              {preview.headers.map((h) => (
                <Table.Th key={h} c={preview.sensitive.includes(h) ? 'orange' : undefined}>
                  {h}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {preview.sample.map((r, i) => (
              <Table.Tr key={i}>
                {r.map((v, j) => (
                  <Table.Td key={j}>{v}</Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>
            Annuler
          </Button>
          <Button onClick={run} loading={busy} disabled={!mapping.email}>
            Importer
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
