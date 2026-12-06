import { useMemo, useState } from 'react';
import { Send, Building2, DoorOpen, Layers } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOperationCategories } from '@/hooks/useOperations';
import { IOperationCategory, ICreateOperationPayload } from '@/types/operations.type';
import { useBuildings, useFloors, useUnits } from '@/hooks/usePatrimoine';
import { useMyTenantProfile } from '@/hooks/useRental';
import { IBuilding, IFloor, IUnit } from '@/types/patrimoine.type';
import OperationService from '@/services/operations';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import FileUploader, { IUploadedFile } from '../common/FileUploader';


function formatCategoryLabel(category: IOperationCategory): string {
	const name = (category.name || '').trim();
	if (!name) return category.code;
	// Preserve les noms deja en casse mixte (ex. "WiFi", "Sécurité")
	if (name === name.toUpperCase()) {
		return `${name[0]}${name.toLowerCase().slice(1)}`;
	}
	return name;
}

function formatFloorLabel(floor: IFloor): string {
	const suffix = floor.name ? ` (${floor.name})` : '';
	if (floor.number === 0) {
		return `Rez-de-chaussée${suffix}`;
	}
	return `Étage ${floor.number}${suffix}`;
}

export default function NewReportForm()
{
	// ==========================================
	// 				 FORM DATA
	// ==========================================
	const [isCommon, setIsCommon] = useState(true);
	const [category, setCategory] = useState<string>('');
	const [selectedBuilding, setSelectedBuilding] = useState<string>('');
	const [selectedFloor, setSelectedFloor] = useState<string>('');
	const [selectedUnit, setSelectedUnit] = useState<string>('');
	const [files, setFiles] = useState<IUploadedFile[]>([]);
	const [operationData, setOperationData] = useState<ICreateOperationPayload>({
		operation_type_code: '',
		title: '',
		description: '',
		priority: 'NORMAL',
		managed_unit: null,
	});
	const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

	// ==========================================
	// 				 SERVICE DATA
	// ==========================================
	const buildingsFilters = useMemo(() => ({ is_active: true }), []);
	const { buildingsList, isLoading: buildingsLoading } = useBuildings(buildingsFilters);

	const floorsFilters = useMemo(() => ({
		building: selectedBuilding || undefined,
		is_active: true,
		ordering: 'number',
		autoFetch: Boolean(isCommon && selectedBuilding),
	}), [isCommon, selectedBuilding]);
	const { floorsList, isLoading: floorsLoading } = useFloors(floorsFilters);

	const commonUnitsFilters = useMemo(() => ({
		floor: selectedFloor || undefined,
		unit_type__is_rentable: false,
		is_active: true,
		autoFetch: Boolean(isCommon && selectedFloor),
	}), [isCommon, selectedFloor]);
	const { unitsList: floorUnitsList, isLoading: unitsLoading } = useUnits(commonUnitsFilters);

	// Fallback defensif si le frontend est deploye avant la mise a jour backend `is_rentable`
	const commonUnitsList = useMemo(() => (
		floorUnitsList.filter((unit: IUnit) => {
			if (unit.is_rentable !== undefined) {
				return unit.is_rentable === false;
			}
			return Boolean(unit.name) && !unit.name!.toLowerCase().includes('chambre');
		})
	), [floorUnitsList]);

	const sortedFloorsList = useMemo(
		() => [...floorsList].sort((a, b) => a.number - b.number),
		[floorsList]
	);

	const { profile: tenantProfile, loading: profileLoading } = useMyTenantProfile();
	const { operationCategoriesList, isLoading: categoriesLoading } = useOperationCategories();
	const navigate = useNavigate();
	const { toast } = useToast();

	// ==========================================
	// 				 FORM HANDLERS
	// ==========================================
	const handleInputChange = (name: string, value: string | null) => {
		setOperationData(prev => ({
			...prev,
			[name]: value
		}));
	};

	const handleCommonChange = (checked: boolean | 'indeterminate') => {
		const nextIsCommon = checked === true;
		setIsCommon(nextIsCommon);
		setSelectedUnit('');
		handleInputChange('managed_unit', null);
	};

	const handleCategoryChange = (value: string) => {
		setCategory(value);
		handleInputChange('operation_type_code', value);
	};

	const handleBuildingChange = (value: string) => {
		setSelectedBuilding(value);
		setSelectedFloor('');
		setSelectedUnit('');
		handleInputChange('managed_unit', null);
	};

	const handleFloorChange = (floorId: string) => {
		setSelectedFloor(floorId);
		setSelectedUnit('');
		handleInputChange('managed_unit', null);
	};

	const handleUnitChange = (unitId: string) => {
		setSelectedUnit(unitId);
		handleInputChange('managed_unit', unitId);
	};

	const handleSubmit = async () => {
		if (!category || !operationData.title.trim() || !operationData.description.trim()) {
			toast({
				variant: 'destructive',
				duration: 3000,
				title: 'Aïe...',
				description: "Tu peux remplir tous les champs obligatoires s'il te plait ? On en a besoin nous."
			});
			return;
		}

		let resolvedUnitId: string | null = operationData.managed_unit ?? null;

		if (isCommon) {
			if (!resolvedUnitId) {
				toast({
					variant: 'destructive',
					duration: 3000,
					title: 'Aïe...',
					description: "Sélectionne le bâtiment, l'étage et l'unité concernée."
				});
				return;
			}
		} else {
			resolvedUnitId = tenantProfile?.current_unit?.id ?? null;
			if (!resolvedUnitId) {
				toast({
					variant: 'destructive',
					duration: 4000,
					title: 'Chambre introuvable',
					description: "Aucune chambre active n'est rattachée à ton profil. Contacte la gestion de la résidence."
				});
				return;
			}
		}

		const payload: ICreateOperationPayload = {
			...operationData,
			operation_type_code: category,
			managed_unit: resolvedUnitId,
		};

		try {
			setIsSubmitting(true);
			const operation = await OperationService.createOperation(payload);

			if (files.length > 0) {
				try {
					const uploadedFiles = files.map(u => u.file);
					await OperationService.uploadOperationPhotos(operation.id, uploadedFiles, 'photo_evidence');
				} catch {
					toast({
						variant: 'destructive',
						duration: 3000,
						title: 'On a un problème...',
						description: "L'application n'arrive pas à uploader certaines photos."
					});
				}
			}

			setOperationData({
				operation_type_code: '',
				title: '',
				description: '',
				priority: 'NORMAL',
				managed_unit: null,
			});
			setFiles([]);
			setCategory('');
			setSelectedBuilding('');
			setSelectedFloor('');
			setSelectedUnit('');

			toast({
				variant: 'default',
				duration: 3000,
				description: 'On a bien reçu ton signalement. Merci.'
			});
			navigate('/reports');
		} catch {
			toast({
				variant: 'destructive',
				duration: 3000,
				title: 'Whoops...',
				description: 'On a des problèmes avec le serveur. Tu peux réessayer plus tard ?'
			});
		} finally {
			setIsSubmitting(false);
		}
	};

	// ==========================================
	// 				 	RENDER
	// ==========================================
	if (buildingsLoading || categoriesLoading) {
		return (
			<div className="flex items-center justify-center py-12">
				<div className="text-center">
					<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
					<p className="mt-4 text-gray-300">Une minute s'il te plait !</p>
				</div>
			</div>
		);
	}

	const myRoomLabel = tenantProfile?.current_unit
		? tenantProfile.current_unit.name || `Chambre ${tenantProfile.current_unit.identifier}`
		: null;

	return (
		<>
			{/* Common Field */}
			<div className="flex items-center space-x-2 p-4 bg-primary/5 rounded-lg">
				<Checkbox
					id="common"
					checked={isCommon}
					onCheckedChange={handleCommonChange}
				/>
				<Label
					htmlFor="common"
					className="text-gray-300 font-medium cursor-pointer"
				>
					{isCommon ? "Il s'agit d'un bien commun" : "Il s'agit de ma chambre"}
				</Label>
			</div>

			{/* Info chambre detectee en mode "ma chambre" */}
			{!isCommon && (
				<div className="p-4 bg-[#2f2014] border border-white/10 rounded-xl text-sm text-gray-200 flex items-center gap-2">
					<DoorOpen className="w-4 h-4 text-primary shrink-0" />
					{profileLoading ? (
						<span>Recherche de ta chambre en cours...</span>
					) : myRoomLabel ? (
						<span>Unité concernée : <strong>{myRoomLabel}</strong></span>
					) : (
						<span className="text-amber-300">
							Aucune chambre active détectée sur ton profil. Contacte la gestion.
						</span>
					)}
				</div>
			)}

			{/* Category */}
			<div className="space-y-2">
				<Label htmlFor="category" className="text-gray-300">
					Catégorie <span className="text-red-500">*</span>
				</Label>
				<Select
					value={category}
					onValueChange={handleCategoryChange}
					disabled={operationCategoriesList.length === 0}
				>
					<SelectTrigger id="category" className="w-full h-12 bg-[#2f2014] border border-white/10 rounded-full p-4 text-white placeholder:text-white-600 focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all">
						<SelectValue
							placeholder={
								operationCategoriesList.length > 0
									? "Sélectionner une catégorie"
									: "Aucune catégorie disponible"
							}
						/>
					</SelectTrigger>
					<SelectContent className="w-full bg-[#2f2014] border border-white/10 rounded-xl p-2 text-white">
						{operationCategoriesList.map((cat: IOperationCategory) => (
							<SelectItem key={cat.id} value={`SIG-${cat.code}`} className="text-white">
								{formatCategoryLabel(cat)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{/* Unit selector (only for common operations) */}
			{isCommon && (
				<div className="space-y-2">
					{/* Building */}
					<div className="space-y-2">
						<Label htmlFor="building" className="text-base font-semibold flex items-center gap-2 text-gray-300">
							<Building2 className="w-4 h-4 text-indigo-600" />
							Bâtiment <span className="text-red-500">*</span>
						</Label>
						<Select
							value={selectedBuilding}
							onValueChange={handleBuildingChange}
						>
							<SelectTrigger id="building" className="w-full h-12 bg-[#2f2014] border border-white/10 rounded-full p-4 text-white">
								<SelectValue placeholder="Sélectionner un bâtiment" />
							</SelectTrigger>
							<SelectContent className="w-full bg-[#2f2014] border border-white/10 rounded-xl p-2 text-white">
								{buildingsList.map((building: IBuilding) => (
									<SelectItem key={building.id} value={building.id} className="text-white">
										{building.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					{/* Floor */}
					<div className="space-y-2">
						<Label
							htmlFor="floor"
							className={`text-gray-300 text-base font-semibold flex items-center gap-2 ${!selectedBuilding ? 'opacity-50' : ''}`}
						>
							<Layers className="w-4 h-4 text-purple-600" />
							Étage <span className="text-red-500">*</span>
						</Label>
						<Select
							value={selectedFloor}
							onValueChange={handleFloorChange}
							disabled={!selectedBuilding || floorsLoading}
						>
							<SelectTrigger id="floor" className="w-full h-12 bg-[#2f2014] border border-white/10 rounded-full p-4 text-white">
								<SelectValue
									placeholder={
										!selectedBuilding
											? "Sélectionner d'abord un bâtiment"
											: floorsLoading
												? "Chargement des étages..."
												: "Sélectionner un étage"
									}
								/>
							</SelectTrigger>
							<SelectContent className="w-full bg-[#2f2014] border border-white/10 rounded-xl p-2 text-white">
								{sortedFloorsList.map((floor: IFloor) => (
									<SelectItem key={floor.id} value={floor.id} className="text-white">
										{formatFloorLabel(floor)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					{/* Unit */}
					<div className="space-y-2">
						<Label
							htmlFor="unit"
							className={`text-gray-300 text-base font-semibold flex items-center gap-2 ${!selectedFloor ? 'opacity-50' : ''}`}
						>
							<DoorOpen className="w-4 h-4 text-pink-600" />
							Unité concernée <span className="text-red-500">*</span>
						</Label>
						<Select
							value={selectedUnit}
							onValueChange={handleUnitChange}
							disabled={!selectedFloor || unitsLoading || commonUnitsList.length === 0}
						>
							<SelectTrigger id="unit" className="w-full h-12 bg-[#2f2014] border border-white/10 rounded-full p-4 text-white">
								<SelectValue
									placeholder={
										!selectedFloor
											? "Sélectionner d'abord un étage"
											: unitsLoading
												? "Chargement des unités..."
												: commonUnitsList.length === 0
													? "Aucun espace commun disponible sur cet étage"
													: "Sélectionner une unité"
									}
								/>
							</SelectTrigger>
							<SelectContent className="w-full bg-[#2f2014] border border-white/10 rounded-xl p-2 text-white">
								{commonUnitsList.map((unit: IUnit) => (
									<SelectItem key={unit.id} value={unit.id} className="text-white">
										{unit.name || unit.identifier}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</div>
			)}

			{/* Report title */}
			<div className="space-y-2">
				<Label htmlFor="titre" className="text-gray-300">
					Titre du signalement <span className="text-red-500">*</span>
				</Label>
				<Input
					id="titre"
					type="text"
					placeholder="Résumé du problème"
					value={operationData.title}
					onChange={(e) => handleInputChange('title', e.target.value)}
					className="w-full h-12 bg-[#2f2014] border border-white/10 rounded-full p-4 text-white placeholder:text-white-600 placeholder:text-sm focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all"
				/>
			</div>

			{/* Report Description */}
			<div className="space-y-2">
				<Label htmlFor="description" className="text-gray-300">
					Description <span className="text-red-500">*</span>
				</Label>
				<Textarea
					id="description"
					placeholder="Décrivez le problème en détail..."
					rows={5}
					value={operationData.description}
					onChange={(e) => handleInputChange('description', e.target.value)}
					className="w-full bg-[#2f2014] border border-white/10 rounded-2xl p-4 text-white placeholder:text-white-600 focus:outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/50 transition-all"
				/>
			</div>

			{/* Photos */}
			<FileUploader
				label="Photos"
				description="Cliquez pour ajouter des photos"
				subDescription="Plusieurs fichiers acceptés (JPG, PNG, etc.)"
				acceptedFileType="image/*"
				maxSize={4}
				files={files}
				onFilesChange={setFiles}
			/>

			{/* Submit button */}
			<Button
				onClick={handleSubmit}
				disabled={isSubmitting}
				size="lg"
				className="w-full shadow-primary/30 shadow-md rounded-full"
			>
				<Send className="mr-2 h-4 w-4" />
				{isSubmitting ? 'Envoi en cours...' : 'Soumettre le signalement'}
			</Button>
		</>
	);
}
