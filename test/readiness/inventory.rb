# frozen_string_literal: true

# Material store: one stock operations screen for an architecture workshop.
# bundle exec ruby test/readiness/server.rb inventory; criteria in inventory/JOBS.md.
APP_THEME = {accent: "#0f6b5c", radius: 6, density: "compact", surface: "cool", font: "system", shadow: "none"}.freeze

ActiveRecord::Schema.define do
  create_table :locations do |t|
    t.string :name, null: false
    t.integer :capacity, :held, null: false, default: 0
  end
  create_table :items do |t|
    t.belongs_to :location, null: false
    t.string :sku, null: false, index: {unique: true}
    t.string :name, :supplier, :unit, null: false
    t.integer :on_hand, :reserved, :spaces, null: false, default: 0
    t.boolean :auto_reorder, null: false, default: false
    t.integer :reorder_point, :reorder_quantity
    t.string :note
    t.datetime :count_requested_at
    t.timestamps
  end
end

# Capacity is counted in pallet spaces. Held spaces are reserved for inbound deliveries.
class Location < ActiveRecord::Base
  has_many :items
  def stored = items.sum(&:spaces)
end

class Item < ActiveRecord::Base
  FREE = "on_hand - reserved"
  LOW = "#{FREE} <= 0 OR (auto_reorder AND #{FREE} <= reorder_point)".freeze
  VIEWS = {"all" => "All stock", "reorder" => "Needs reorder", "count" => "Count requested"}.freeze
  SORTS = {"name" => "Name", "free" => "Least free stock", "location" => "Location"}.freeze

  belongs_to :location
  validates :name, presence: true, length: {maximum: 160}
  validates :on_hand, numericality: {only_integer: true, greater_than_or_equal_to: 0}
  validate :covers_reservations, if: -> { on_hand && errors[:on_hand].empty? }
  with_options if: :auto_reorder do
    validates :reorder_point, numericality: {only_integer: true, greater_than_or_equal_to: 0}
    validates :reorder_quantity, numericality: {only_integer: true, greater_than: 0}
  end

  scope :in_view, ->(view) {
    case view
    when "reorder" then where(LOW)
    when "count" then where.not(count_requested_at: nil)
    else all
    end
  }
  scope :search, ->(query) {
    query.to_s.split.reduce(all) do |scope, word|
      term = "%#{sanitize_sql_like(word)}%"
      scope.where("items.name LIKE :term ESCAPE '\\' OR sku LIKE :term ESCAPE '\\' OR supplier LIKE :term ESCAPE '\\'", term: term)
    end
  }
  scope :sorted, ->(sort) {
    case sort
    when "free" then order(Arel.sql(FREE), :name)
    when "location" then joins(:location).order("locations.name", :name)
    else order(:name)
    end
  }

  def to_param = sku
  def free = on_hand - reserved

  # Only exceptions are labeled; ordinary stock has no state.
  def state
    if free <= 0 then ["Out of stock", :danger]
    elsif auto_reorder && free <= reorder_point then ["Reorder", :warning]
    end
  end

  private

  def covers_reservations
    errors.add(:on_hand, "can’t be below the #{reserved} already reserved for projects") if on_hand < reserved
  end
end

# One name per field, so labels and validation messages agree.
I18n.backend.store_translations(:en,
  activerecord: {attributes: {item: {auto_reorder: "Reorder automatically", reorder_point: "Reorder at",
                                     reorder_quantity: "Order quantity", note: "Storage note"}}},
  helpers: {hint: {item: {auto_reorder: "Flags the item when free stock reaches the threshold."}}})

LOCATIONS = [["Cold store", 24, 3], ["Main hall", 120, 14], ["Sheet racks", 60, 6], ["Yard canopy", 48, 10]]
  .to_h { |name, capacity, held| [name, Location.create!(name:, capacity:, held:)] }

# SKU, name, supplier, unit, location, on hand, reserved, spaces, reorder point and quantity
[
  ["WD-0142", "Oiled European oak acoustic wall panel, tongue and groove, 2400 × 600 × 22 mm, fire class B-s1,d0", "Holzwerk Lindau Akustik- und Innenausbau GmbH", "panels", "Main hall", 186, 40, 14, 60, 120],
  ["WD-0157", "Birch plywood, 18 mm, 2500 × 1250 mm", "Nordic Ply", "sheets", "Sheet racks", 74, 52, 6, 30, 80],
  ["WD-0163", "Cross-laminated spruce offcut, 90 mm", "Holzwerk Lindau Akustik- und Innenausbau GmbH", "pieces", "Yard canopy", 21, 4, 5],
  ["WD-0188", "Larch cladding board, charred and brushed on one face, 27 × 145 mm", "Atelier Brandholz", "metres", "Yard canopy", 640, 610, 9, 100, 400],
  ["MS-0204", "Handmade clinker brick, waterstruck, mixed kiln tones from ember to graphite, 228 × 108 × 54 mm", "Ziegelei Petersen", "bricks", "Yard canopy", 4820, 3600, 11, 1000, 2500],
  ["MS-0211", "Terrazzo floor tile, Verona aggregate, honed", "Marmi Scala", "m²", "Main hall", 96, 96, 4, 40, 90],
  ["MS-0219", "Lime plaster, natural white, 25 kg", "Kalkhaus", "bags", "Main hall", 128, 20, 6, 48, 96],
  ["MS-0226", "Rammed earth test block", "Earthworks Lab", "blocks", "Main hall", 12, 0, 2],
  ["GL-0301", "Low-iron laminated glass, satin interlayer, 10.8 mm", "Glas Trösch", "panes", "Sheet racks", 18, 15, 4, 6, 12],
  ["GL-0308", "Cast glass sample set", "Studio Vitrum", "sets", "Main hall", 9, 1, 1],
  ["GL-0315", "Channel glass, thermally toughened, 262 × 60 × 7 mm, cut to 3.2 m for the Glass pavilion entrance", "Lamberts", "channels", "Sheet racks", 44, 44, 7, 10, 40],
  ["MT-0402", "Blackened steel angle, 50 × 50 × 5 mm", "Stahlbau Kern", "lengths", "Sheet racks", 132, 30, 6, 40, 60],
  ["MT-0409", "Perforated aluminium sheet, 3 mm", "Metallbau Ost", "sheets", "Sheet racks", 27, 6, 3, 12, 24],
  ["MT-0416", "Patinated zinc standing-seam profile", "RheinZinc Supply", "metres", "Yard canopy", 310, 120, 6, 80, 200],
  ["MT-0423", "Stainless façade anchor, M12", "Fixing Works", "boxes", "Main hall", 63, 8, 2, 20, 40],
  ["IN-0501", "Wood fibre insulation board, 160 mm", "Steico Partner", "boards", "Main hall", 210, 180, 18, 60, 160],
  ["IN-0508", "Cellular glass insulation, 120 mm", "Foamglas Depot", "boards", "Main hall", 88, 12, 8, 30, 60],
  ["IN-0515", "Hemp acoustic batt, 60 mm", "Hanffaser", "packs", "Main hall", 36, 4, 5],
  ["AD-0602", "Casein paint base, unpigmented", "Kreidezeit Vertrieb", "tubs", "Cold store", 14, 11, 2, 6, 24],
  ["AD-0609", "Structural silicone, two-part, black", "Fixing Works", "kits", "Cold store", 22, 5, 3, 10, 20],
  ["AD-0616", "Bio-based epoxy resin for timber repair, slow hardener included, store between 5 and 15 °C", "Kreidezeit Vertrieb", "kits", "Cold store", 7, 2, 2, 8, 16],
  ["TX-0701", "Undyed wool felt, 5 mm", "Filzfabrik Fulda", "metres", "Main hall", 145, 22, 3, 50, 100],
  ["TX-0708", "Linen acoustic curtain fabric", "Leinenweberei Hoffmann", "metres", "Main hall", 58, 0, 2],
  ["TX-0715", "Recycled denim batt sample", "Hanffaser", "packs", "Main hall", 3, 0, 1]
].each do |sku, name, supplier, unit, location, on_hand, reserved, spaces, reorder_point, reorder_quantity|
  Item.create!(sku:, name:, supplier:, unit:, location: LOCATIONS.fetch(location), on_hand:, reserved:, spaces:,
    reorder_point:, reorder_quantity:, auto_reorder: !reorder_point.nil?,
    count_requested_at: (Time.utc(2026, 12, 21, 9) if %w[MS-0204 AD-0602].include?(sku)))
end

require_relative "space"

class InventoryController < ReadinessController
  include WarehouseSpace
  protect_from_forgery with: :exception
  before_action :set_item, only: %i[edit update]
  helper_method :capacity_summary, :filters, :items

  def index; end
  def edit; end

  def update
    if @item.update(item_params)
      flash[:notice] = "Saved #{@item.sku}"
      respond_to do |format|
        format.turbo_stream if turbo_frame_request?
        format.html { redirect_to root_path(filters), status: :see_other }
      end
    else
      render :edit, formats: :html, status: :unprocessable_content
    end
  end

  def count
    chosen = Item.where(sku: Array(params[:skus]))
    requested = params[:count] != "clear"
    changed = chosen.update_all(count_requested_at: (Time.current if requested), updated_at: Time.current)
    message = changed.zero? ? "Select at least one item" : "Count #{requested ? "requested for" : "cleared for"} #{helpers.pluralize(changed, "item")}"
    redirect_to root_path(filters), status: :see_other, flash: {(changed.zero? ? :alert : :notice) => message}
  end

  private

  def set_item = @item = Item.find_by!(sku: params[:sku])

  def item_params
    input = params.expect(item: %i[name on_hand location_id auto_reorder reorder_point reorder_quantity note])
    # Keep stored thresholds even when a no-script form sends inactive fields.
    return input if ActiveModel::Type::Boolean.new.cast(input[:auto_reorder])
    input.except(:reorder_point, :reorder_quantity)
  end

  # The list state travels in every URL, so each response rebuilds the same list.
  def filters = params.permit(:view, :q, :location, :sort, :theme).to_h.compact_blank.symbolize_keys

  def items
    @items ||= begin
      scope = Item.includes(:location).in_view(filters[:view]).search(filters[:q])
      scope = scope.where(location_id: filters[:location]) if filters[:location]
      scope.sorted(filters[:sort]).to_a
    end
  end

  def capacity_summary
    locations = Location.includes(:items).order(:name)
    locations = locations.where(id: filters[:location]) if filters[:location]
    [{ui: :collapsible, label: "Storage capacity", icon: :box, children: space_summary(locations)}]
  end
end

Rails.application.routes.draw do
  root "inventory#index"
  patch "/count", to: "inventory#count", as: :count
  get "/items/:sku/edit", to: "inventory#edit", as: :edit_item
  patch "/items/:sku", to: "inventory#update", as: :item
end
