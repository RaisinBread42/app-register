'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {cimaProviderRoute, cimaProvidersExportRoute} from '@/lib/constants';
import type {AppRef, Arrangement, LegalEntity, ProviderInput, ProviderRegister, ProviderSuggestion} from '@/lib/ui/api-client';
import {ARRANGEMENT_GAP_LABEL, ARRANGEMENT_STATUS_LABEL, ARRANGEMENT_CRITICALITY_LABEL, NEW_PROVIDER, SUGGESTION_SOURCE_LABEL, UNKNOWN_LOCATION, countryName, gapCountText, linkTargetOptions} from '@/lib/ui/cima-providers';
import {NOT_SET} from '@/lib/ui/copy';
import {createProviderAction, linkProviderAppsAction} from '../../../../actions';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {useAction} from '../../../../_components/use-action';
import {MaterialityBadge} from './MaterialityBadge';

type Props = {
  entity: LegalEntity;
  register: ProviderRegister;
  /** A compliance owner, a contributor or a tenant admin, on an entity that is not archived. */
  mayRecord: boolean;
  apps: AppRef[];
  keys: {add: string; suggestions: Record<string, string>};
};

const EMPTY_PROVIDER: ProviderInput = {legalName: '', services: null, isAffiliate: false, appIds: []};

/**
 * [97] Providers: which outside parties does this entity depend on, and what is missing from their arrangements? The
 * arrangements with gaps come first; then every arrangement, the concentration by provider and by country, and the
 * register's suppliers and hosting providers to link. Adding a provider is the one primary action.
 */
export function ProvidersView({entity, register, mayRecord, apps, keys}: Props) {
  const [isAdding, setAdding] = useState(false);
  const [values, setValues] = useState(EMPTY_PROVIDER);
  const [linking, setLinking] = useState<ProviderSuggestion | null>(null);
  const [linkIds, setLinkIds] = useState<string[]>([]);
  const [linkTo, setLinkTo] = useState<string>(NEW_PROVIDER);
  const add = useAction();
  const link = useAction();
  const arrangements = register.providers.flatMap((provider) => provider.arrangements);
  const withGaps = arrangements.filter((arrangement) => arrangement.gaps.length > 0);
  const closeAdd = () => {
    setAdding(false);
    setValues(EMPTY_PROVIDER);
    add.clearError();
  };
  const openLink = (suggestion: ProviderSuggestion) => {
    link.clearError();
    setLinkIds(suggestion.apps.map((app) => app.id));
    setLinkTo(suggestion.providerId ?? NEW_PROVIDER);
    setLinking(suggestion);
  };
  const confirmLink = () => {
    if (!linking) return;
    const done = () => setLinking(null);
    link.run(
      () =>
        linkTo !== NEW_PROVIDER
          ? linkProviderAppsAction(keys.suggestions[linking.name], entity.id, linkTo, linkIds)
          : createProviderAction(keys.suggestions[linking.name], entity.id, {legalName: linking.name, services: null, isAffiliate: false, appIds: linkIds}),
      done,
    );
  };

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
          <VStack gap={2}>
            <Heading level={2}>
              {arrangements.length === 0
                ? 'No outsourcing arrangements recorded yet'
                : withGaps.length === 0
                  ? 'Nothing is missing from the arrangements recorded'
                  : `${withGaps.length} ${withGaps.length === 1 ? 'arrangement is' : 'arrangements are'} missing something`}
            </Heading>
            <Text color="secondary">
              Unknown materiality is shown as a gap, never as not material. A material arrangement needs a contract and complete due diligence; a terminated one needs exit and data-return evidence.
            </Text>
          </VStack>
          <HStack gap={2} vAlign="center">
            {/* A plain page load, so the file downloads and nothing prefetches it. */}
            {arrangements.length > 0 && (
              <Link weight="semibold" onClick={() => window.location.assign(cimaProvidersExportRoute(entity.id))}>
                Export register (CSV)
              </Link>
            )}
            {mayRecord && <Button label="Add provider" variant="primary" onClick={() => setAdding(true)} />}
          </HStack>
        </HStack>
      </Card>

      <PanelCard title="Arrangements" subtitle="Every outsourcing arrangement, with what each one is missing. Each change is kept in the provider's history." isFlush>
        <Table
          aria-label="Outsourcing arrangements"
          data={arrangements}
          idKey="id"
          emptyState={<EmptyState title="No arrangements yet" description="Open a provider to record what it does for this entity and whether that is material." isCompact />}
          columns={[
            {key: 'provider', header: 'Provider', renderCell: (row: Arrangement) => <Link href={cimaProviderRoute(entity.id, row.providerId)}>{row.providerName}</Link>},
            {key: 'service', header: 'Service', renderCell: (row: Arrangement) => row.service},
            {key: 'materiality', header: 'Materiality', renderCell: (row: Arrangement) => <MaterialityBadge materiality={row.materiality} />},
            {key: 'criticality', header: 'Criticality', renderCell: (row: Arrangement) => (row.criticality ? ARRANGEMENT_CRITICALITY_LABEL[row.criticality] : NOT_SET)},
            {key: 'status', header: 'Status', renderCell: (row: Arrangement) => ARRANGEMENT_STATUS_LABEL[row.status]},
            {
              key: 'gaps',
              header: 'Missing',
              renderCell: (row: Arrangement) =>
                row.gaps.length === 0 ? (
                  <Text color="secondary">{gapCountText(0)}</Text>
                ) : (
                  <VStack gap={0.5}>
                    <Badge label={gapCountText(row.gaps.length)} variant="warning" />
                    <Text type="supporting" color="secondary">
                      {row.gaps.map((gap) => ARRANGEMENT_GAP_LABEL[gap]).join(', ')}
                    </Text>
                  </VStack>
                ),
            },
          ]}
        />
      </PanelCard>

      <PanelCard title="Concentration by provider" subtitle="Every provider, with its open arrangements (proposed or active) and linked applications. Open one to record an arrangement." isFlush>
        <Table
          aria-label="Concentration by provider"
          data={register.concentration.byProvider.map((row) => ({...row, id: row.provider.id}))}
          idKey="id"
          emptyState={<EmptyState title="No providers yet" description="Add the outside parties this entity relies on, such as cloud hosts and outsourced services." isCompact />}
          columns={[
            {key: 'provider', header: 'Provider', renderCell: (row) => <Link href={cimaProviderRoute(entity.id, row.provider.id)}>{row.provider.name}</Link>},
            {key: 'arrangements', header: 'Arrangements', renderCell: (row) => row.arrangements},
            {key: 'material', header: 'Material', renderCell: (row) => row.material},
            {key: 'unknown', header: 'Materiality unknown', renderCell: (row) => row.unknownMateriality},
            {key: 'apps', header: 'Applications', renderCell: (row) => (row.apps.length ? row.apps.map((app) => app.name).join(', ') : NOT_SET)},
          ]}
        />
      </PanelCard>

      <PanelCard title="Concentration by jurisdiction" subtitle="Each country an open arrangement is run from or keeps data in; those with no country recorded are an unknown location." isFlush>
        <Table
          aria-label="Concentration by jurisdiction"
          data={register.concentration.byJurisdiction.map((row) => ({...row, id: row.countryCode ?? UNKNOWN_LOCATION}))}
          idKey="id"
          emptyState={<EmptyState title="No countries recorded yet" description="Record where each arrangement is run from and where its data is held." isCompact />}
          columns={[
            {key: 'country', header: 'Country', renderCell: (row) => countryName(row.countryCode)},
            {key: 'providers', header: 'Providers', renderCell: (row) => row.providers.map((provider) => provider.name).join(', ')},
            {key: 'arrangements', header: 'Arrangements', renderCell: (row) => row.arrangements},
            {key: 'material', header: 'Material', renderCell: (row) => row.material},
          ]}
        />
      </PanelCard>

      <PanelCard title="From the register" subtitle="Suppliers and hosting providers named on your applications. Nothing is linked until you confirm it, and the applications are not changed." isFlush>
        <Table
          aria-label="Providers named in the register"
          data={register.suggestions.map((row) => ({...row, id: row.name}))}
          idKey="id"
          emptyState={<EmptyState title="Nothing to link" description="Every supplier and hosting provider named in the register is linked, or none is named yet." isCompact />}
          columns={[
            {key: 'name', header: 'Named as', renderCell: (row) => row.name},
            {key: 'sources', header: 'From', renderCell: (row) => row.sources.map((source) => SUGGESTION_SOURCE_LABEL[source]).join(', ')},
            {key: 'apps', header: 'Applications', renderCell: (row) => row.apps.map((app) => app.name).join(', ')},
            ...(mayRecord
              ? [
                  {
                    key: 'actions',
                    header: '',
                    renderCell: (row: ProviderSuggestion) => (
                      <HStack justify="end">
                        <Button label={row.providerId ? `Link to ${row.name}` : `Add ${row.name} as a provider`} variant="secondary" size="sm" onClick={() => openLink(row)} />
                      </HStack>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </PanelCard>

      <EditDialog
        title="Add provider"
        subtitle={entity.legalName}
        isOpen={isAdding}
        onClose={closeAdd}
        onSave={() => add.run(() => createProviderAction(keys.add, entity.id, values), closeAdd)}
        isSaving={add.isPending}
        error={add.error}
        saveLabel="Add provider"
        isSaveDisabled={!values.legalName.trim()}>
        <ProviderFields values={values} onChange={setValues} />
        <MultiSelector
          label="Applications that rely on it"
          options={apps.map((app) => ({value: app.id, label: app.name}))}
          value={values.appIds ?? []}
          onChange={(appIds) => setValues({...values, appIds})}
          triggerDisplay="labels"
          placeholder="None yet"
          emptyText="No applications in the register yet"
          hasSearch
          isOptional
        />
      </EditDialog>
      <EditDialog
        title={linking ? (linking.providerId ? `Link to ${linking.name}` : `Add ${linking.name} as a provider`) : ''}
        isOpen={linking !== null}
        onClose={() => setLinking(null)}
        onSave={confirmLink}
        isSaving={link.isPending}
        error={null}
        saveLabel={linkTo !== NEW_PROVIDER ? 'Link applications' : 'Add provider'}
        isSaveDisabled={linkIds.length === 0}>
        <FormError error={link.error} />
        <Selector
          label="Link to"
          description="A provider already recorded, the closest name first, or a new provider with this name."
          options={linking ? linkTargetOptions(linking, register.providers) : []}
          value={linkTo}
          onChange={(value) => setLinkTo(value ?? NEW_PROVIDER)}
          isRequired
        />
        <MultiSelector
          label="Applications that rely on it"
          description="Untick any that do not. The applications' supplier and hosting details stay as they are."
          options={(linking?.apps ?? []).map((app) => ({value: app.id, label: app.name}))}
          value={linkIds}
          onChange={setLinkIds}
          triggerDisplay="labels"
          isRequired
        />
      </EditDialog>
    </VStack>
  );
}

/** A provider's own fields, for adding one and for changing it. */
export function ProviderFields({values, onChange}: {values: ProviderInput; onChange: (values: ProviderInput) => void}) {
  return (
    <>
      <TextInput label="Legal name" value={values.legalName} onChange={(legalName) => onChange({...values, legalName})} isRequired />
      <TextArea label="Services" description="What the provider does for this entity." value={values.services ?? ''} onChange={(services) => onChange({...values, services: services || null})} isOptional />
      <Switch label="An affiliate (in the same group as this entity)" value={values.isAffiliate} onChange={(isAffiliate) => onChange({...values, isAffiliate})} />
    </>
  );
}
