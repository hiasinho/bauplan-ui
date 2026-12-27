# frozen_string_literal: true

ActiveRecord::Schema.define do
  create_table :contacts do |t|
    t.string :name, :email, null: false
  end
  create_table :briefs do |t|
    t.string :name, null: false, collation: "NOCASE"
    t.index :name, unique: true
    t.string :time_zone, null: false
    t.text :notes
    t.references :contact, null: false, foreign_key: true
    t.boolean :send_copy, null: false, default: false
  end
end

class Contact < ActiveRecord::Base
  normalizes :name, :email, with: ->(value) { value.strip }
  validates :name, presence: true
  validates :email, presence: true, format: {with: URI::MailTo::EMAIL_REGEXP, allow_blank: true}
end

class Brief < ActiveRecord::Base
  TIME_ZONES = ActiveSupport::TimeZone.all.map do |zone|
    [zone.name, zone.tzinfo.canonical_identifier].freeze
  end.freeze

  # Report missing or invalid contacts on the bound select, not on the association.
  belongs_to :contact, optional: true
  normalizes :name, with: ->(value) { value.strip }
  normalizes :time_zone, with: ->(value) {
    zone = value.strip
    ActiveSupport::TimeZone[zone]&.tzinfo&.canonical_identifier || zone
  }
  validates :name, presence: true, uniqueness: {case_sensitive: false, allow_blank: true}
  validates :send_copy, inclusion: {in: [true, false]}
  validate :valid_time_zone, :valid_contact

  private

  def valid_time_zone
    errors.add(:time_zone, :invalid) unless time_zone.present? && ActiveSupport::TimeZone[time_zone]
  end

  def valid_contact
    unless /\A[1-9][0-9]*\z/.match?(contact_id_before_type_cast.to_s) && contact
      errors.add(:contact_id, "must be an existing contact")
    end
  end
end

noor = Contact.create!(name: "Noor Haddad", email: "noor@fernhill.example")
priya = Contact.create!(name: "Priya Raman", email: "priya@fernhill.example")
Brief.create!(name: "Garden court pavilion", time_zone: "London", contact: noor, send_copy: true,
  notes: "Confirm the courtyard access hours and the position of the temporary hoarding.")
Brief.create!(name: "West studio retrofit", time_zone: "Tokyo", contact: priya,
  notes: "Record the existing oak joinery before work starts.")

class BriefsController < ReadinessController
  protect_from_forgery with: :exception
  layout -> { turbo_frame_request? ? "turbo_rails/frame" : "briefs" }
  before_action :load_brief, only: %i[edit update]

  def default_url_options = params[:theme] == "dark" ? {theme: "dark"} : {}

  def index
    @briefs = Brief.includes(:contact).order(:name)
  end

  def edit
    load_editor
  end

  def update
    if @brief.update(params.expect(brief: %i[name time_zone notes contact_id send_copy]))
      redirect_to root_path, status: :see_other, notice: "Site brief saved"
    else
      load_editor
      render :edit, formats: :html, status: :unprocessable_content
    end
  end

  def new_contact
    @brief = Brief.find(params[:brief_id])
    @contact = Contact.new
  end

  def create_contact
    @brief = Brief.find(params[:brief_id])
    @contact = Contact.new(params.expect(contact: %i[name email]))
    saved = @contact.save

    respond_to do |format|
      format.turbo_stream do
        # Select the new contact in the draft; the brief changes only on its own PATCH.
        @brief.contact = @contact if saved
        @new_contact = Contact.new if saved
        load_editor
        render :create_contact, layout: false, status: saved ? :ok : :unprocessable_content
      end
      format.html do
        if saved
          redirect_to new_brief_contact_path(@brief), status: :see_other, notice: "Contact added"
        else
          render :new_contact, status: :unprocessable_content
        end
      end
    end
  end

  private

  def load_brief
    @brief = Brief.find(params[:id])
  end

  def load_editor
    @contact ||= Contact.new
    @contacts = Contact.order(:name, :id)
    @time_zones = Brief::TIME_ZONES
    # Rails names only a subset of IANA zones. Keep an unlisted or rejected
    # value selected rather than silently switching to the first option.
    zone = @brief.time_zone.to_s
    @time_zones = [[zone.presence || "Choose a time zone", zone]] + @time_zones unless @time_zones.any? { |_, value| value == zone }
  end
end

Rails.application.routes.draw do
  root "briefs#index"
  get "/briefs/:id/edit", to: "briefs#edit", as: :edit_brief
  patch "/briefs/:id", to: "briefs#update", as: :brief
  get "/briefs/:brief_id/contacts/new", to: "briefs#new_contact", as: :new_brief_contact
  post "/briefs/:brief_id/contacts", to: "briefs#create_contact", as: :brief_contacts
end
