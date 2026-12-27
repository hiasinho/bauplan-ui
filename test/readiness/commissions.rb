# frozen_string_literal: true

# West studio: keep the survey and proposed work together until the technician confirms.
ActiveRecord::Schema.define do
  create_table :commission_reports do |t|
    t.string :studio, :title, :location, null: false
    t.text :note, null: false
    t.date :revisit_date, null: false
    t.json :area_codes, null: false, default: []
    t.integer :score, null: false
    t.integer :lock_version, null: false, default: 0
  end
  create_table :commission_owners do |t|
    t.string :studio, :name, null: false
    t.boolean :eligible, null: false, default: true
  end
  create_table :commission_follow_ups do |t|
    t.references :commission_report, null: false, foreign_key: true
    t.references :owner, null: false, foreign_key: {to_table: :commission_owners}
    t.string :title, :priority, null: false
    t.text :why, null: false
    t.text :access_note
    t.date :due_on, null: false
  end
  create_table :commission_drafts do |t|
    t.references :commission_report, null: false, foreign_key: true, index: false
    t.string :editor_key, null: false
    t.integer :report_version, null: false
    t.json :report_fields, :follow_up_fields, null: false, default: {}
    t.string :handoff_token
    t.index %i[editor_key commission_report_id], unique: true
  end
end

class CommissionDateValidator < ActiveModel::EachValidator
  def validate_each(record, attribute, value)
    raw = record.public_send(:"#{attribute}_before_type_cast").to_s
    record.errors.add(attribute, "must be a valid date") unless value && raw == value.iso8601
  end
end

class CommissionReport < ActiveRecord::Base
  AREAS = {print: "Print room", courtyard: "Courtyard", stair: "North stair", store: "Material store"}.stringify_keys.freeze

  has_many :follow_ups, class_name: "CommissionFollowUp"
  has_many :drafts, class_name: "CommissionDraft"

  validates :note, presence: true, length: {maximum: 1000}
  validates :revisit_date, presence: true, commission_date: {allow_blank: true}
  validates :score, numericality: {only_integer: true, in: 0..10}
  validate :known_areas

  private

  def known_areas
    if area_codes.empty?
      errors.add(:area_codes, "must include at least one area")
    elsif (area_codes - AREAS.keys).any?
      errors.add(:area_codes, "must be areas from the list")
    end
  end
end

class CommissionOwner < ActiveRecord::Base
  scope :available_in, ->(studio) { where(studio:, eligible: true) }
end

class CommissionFollowUp < ActiveRecord::Base
  PRIORITIES = {"routine" => "Routine", "urgent" => "Urgent"}.freeze
  OWNER_ID = /\A[1-9]\d{0,17}\z/

  belongs_to :commission_report
  belongs_to :owner, class_name: "CommissionOwner", optional: true # checked against the report's roster below

  validates :title, presence: true, length: {maximum: 120}
  validates :why, presence: true, length: {maximum: 1000}
  validates :due_on, presence: true, commission_date: {allow_blank: true}
  validates :priority, inclusion: {in: PRIORITIES.keys}
  validates :access_note, presence: true, length: {maximum: 500}, if: :urgent?
  validates :owner_id, presence: true
  validate :eligible_owner, if: -> { owner_id_before_type_cast.present? }
  before_save { self.access_note = nil unless urgent? }

  private

  def urgent? = priority == "urgent"

  def eligible_owner
    raw = owner_id_before_type_cast.to_s
    return if OWNER_ID.match?(raw) &&
      CommissionOwner.available_in(commission_report.studio).exists?(id: raw)

    errors.add(:owner_id, "is no longer available. Choose another owner")
  end
end

class CommissionDraft < ActiveRecord::Base
  belongs_to :commission_report
end

I18n.backend.store_translations(:en, activerecord: {attributes: {
  commission_report: {area_codes: "Areas", revisit_date: "Revisit date"},
  commission_follow_up: {why: "Why it matters", due_on: "Due date", access_note: "Access instructions", owner_id: "Owner"}
}})

CommissionReport.create!(studio: "west", title: "East wing air balance", location: "West studio",
  note: "Supply readings are within tolerance. The print room extract needs a second check.",
  revisit_date: Date.new(2027, 1, 19), area_codes: ["print"], score: 6)
CommissionReport.create!(studio: "north", title: "Plant room fan test", location: "North studio",
  note: "Fan speed was verified under load.", revisit_date: Date.new(2027, 1, 20), area_codes: ["store"], score: 8)
CommissionOwner.create!(studio: "west", name: "Noor Haddad")
CommissionOwner.create!(studio: "west", name: "Priya Raman")
CommissionOwner.create!(studio: "north", name: "Marek Zielinski")

class CommissionsController < ReadinessController
  protect_from_forgery with: :exception
  before_action :no_store
  before_action :require_technician, except: %i[roster remove_owner]
  before_action :require_dispatcher, only: %i[roster remove_owner]
  before_action :load_report, only: %i[show edit update follow_up submit_follow_up]

  rescue_from ActionController::InvalidAuthenticityToken, with: -> { head :unprocessable_content }
  rescue_from ActiveRecord::RecordNotFound, with: -> { head :not_found }

  def default_url_options = params[:theme] == "dark" ? {theme: "dark"} : {}

  def index = redirect_to commission_report_path(reports.first!)

  def show
    @follow_ups = @report.follow_ups.includes(:owner).order(:id)
  end

  def edit
    @draft = drafts.first
    apply_report_fields if @draft
    report_form
  end

  def update
    intent = params.expect(:intent)
    return head :bad_request unless %w[save handoff].include?(intent)

    fields = params.expect(commission_report: [:note, :revisit_date, :score, area_codes: []]).to_h
    fields[:area_codes] = Array(fields[:area_codes]).compact_blank.uniq
    posted_version = params.expect(:report_version).to_s
    outcome = CommissionDraft.transaction do
      @report.reload
      @draft = drafts.first_or_initialize
      @draft.report_fields = fields
      @draft.report_version ||= @report.lock_version
      apply_report_fields
      if posted_version != @report.lock_version.to_s || @draft.report_version != @report.lock_version
        prepare_report_review
        :reject
      elsif !@report.valid?
        @draft.update!(handoff_token: nil)
        :reject
      elsif intent == "handoff"
        @draft.update!(handoff_token: SecureRandom.hex(16), follow_up_fields: {})
        :handoff
      else
        @report.save!
        @draft.destroy! if @draft.persisted?
        :saved
      end
    end

    case outcome
    when :reject then report_form(:unprocessable_content)
    when :handoff then redirect_to commission_follow_up_path(@report), status: :see_other
    when :saved then redirect_to commission_report_path(@report), status: :see_other, notice: "Visit report saved"
    end
  end

  def follow_up
    @draft = active_draft
    return redirect_to edit_commission_report_path(@report), status: :see_other unless @draft

    apply_report_fields
    build_follow_up
    follow_up_form
  end

  def submit_follow_up
    intent = params.expect(:intent)
    return head :bad_request unless %w[cancel confirm].include?(intent)

    draft_id = params.expect(:draft_id)
    return head :bad_request unless /\A[0-9a-f]{32}\z/.match?(draft_id.to_s)

    # SQLite's immediate transaction serializes roster changes and consumes the draft once.
    # Read the active draft and recheck eligibility inside it, not from the earlier form GET.
    outcome = CommissionDraft.transaction do
      @report.reload
      @draft = active_draft
      next :finished unless @draft
      next :replaced unless draft_id == @draft.handoff_token

      if intent == "cancel"
        @draft.update!(handoff_token: nil, follow_up_fields: {})
        :cancelled
      else
        confirm_draft
      end
    end

    case outcome
    when :cancelled then redirect_to edit_commission_report_path(@report), status: :see_other
    when :edit then report_form(:unprocessable_content)
    when :reject then follow_up_form(:unprocessable_content)
    when :finished then redirect_to commission_report_path(@report), status: :see_other
    when :replaced
      redirect_to commission_follow_up_path(@report), status: :see_other, alert: "This follow-up was replaced in another tab"
    when :saved then redirect_to commission_report_path(@report), status: :see_other, notice: "Visit report and follow-up saved"
    end
  end

  def roster
    @owners = available_owners.order(:id)
    render :dispatch
  end

  def remove_owner
    available_owners.find(params[:id]).update!(eligible: false)
    redirect_to commission_dispatch_path, status: :see_other, notice: "Owner is no longer available for new work"
  end

  private

  STUDIO = "west"

  # Synthetic identities on the loopback server only. Roles and studio never come from the form.
  def require_technician
    head :forbidden unless request.headers["X-West-Studio-Role"].nil?
  end

  def require_dispatcher
    head :forbidden unless request.headers["X-West-Studio-Role"] == "dispatcher"
  end

  def reports = CommissionReport.where(studio: STUDIO)
  def load_report = @report = reports.find(params[:id])
  def available_owners = CommissionOwner.available_in(STUDIO)

  def drafts
    @report.drafts.where(editor_key: session[:commission_editor] ||= SecureRandom.hex(16))
  end

  def active_draft = drafts.where.not(handoff_token: nil).first

  def apply_report_fields = @report.assign_attributes(@draft.report_fields)

  def build_follow_up
    fields = {"priority" => "routine"}.merge(@draft.follow_up_fields)
    @follow_up = CommissionFollowUp.new(fields.merge(commission_report: @report))
  end

  def confirm_draft
    fields = params.expect(commission_follow_up: %i[title why due_on priority access_note owner_id]).to_h
    fields[:owner_id] = nil unless CommissionFollowUp::OWNER_ID.match?(fields[:owner_id].to_s)
    @draft.follow_up_fields = fields
    apply_report_fields
    build_follow_up
    if @draft.report_version != @report.lock_version || !@report.valid?
      prepare_report_review
      :edit
    elsif !@follow_up.valid?
      @draft.save!
      :reject
    else
      @report.save!
      @follow_up.save!
      @draft.destroy!
      :saved
    end
  end

  def prepare_report_review
    @draft.update!(report_version: @report.lock_version, handoff_token: nil)
    @report.errors.add(:base, "Review the visit report before continuing; it may have changed in another session")
  end

  def report_form(status = :ok)
    @report_version = @draft&.report_version || @report.lock_version
    @area_options = CommissionReport::AREAS.map { |value, label| {value:, label:} }
    render :edit, formats: :html, status:
  end

  def follow_up_form(status = :ok)
    @draft_id = @draft.handoff_token
    @owner_options = available_owners.order(:id).map { |owner| {value: owner.id.to_s, label: owner.name} }
    render :follow_up, formats: :html, status:
  end
end

Rails.application.routes.draw do
  root "commissions#index"
  get "/visits/:id", to: "commissions#show", as: :commission_report
  get "/visits/:id/edit", to: "commissions#edit", as: :edit_commission_report
  patch "/visits/:id", to: "commissions#update"
  get "/visits/:id/follow-up", to: "commissions#follow_up", as: :commission_follow_up
  patch "/visits/:id/follow-up", to: "commissions#submit_follow_up"
  get "/dispatch", to: "commissions#roster", as: :commission_dispatch
  patch "/dispatch/owners/:id", to: "commissions#remove_owner", as: :commission_dispatch_owner
end
