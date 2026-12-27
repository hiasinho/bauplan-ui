# frozen_string_literal: true

# One workshop's drawing queue. Each reviewer has one profile shared across drawings.
ActiveRecord::Schema.define do
  create_table :studios do |t|
    t.string :name, :email, null: false
  end
  create_table :reviewers do |t|
    t.references :studio, null: false, foreign_key: true
    t.string :name, :frequency, null: false
    t.boolean :email_updates, null: false, default: true
  end
  create_table :reviews do |t|
    t.references :reviewer, null: false, foreign_key: true
    t.string :number, :title, :project, :revision, :status, :note, null: false
    t.datetime :archived_at
  end
end

class Studio < ActiveRecord::Base
  has_many :reviewers
  has_many :reviews, through: :reviewers
  validates :name, presence: true, length: {maximum: 80}
  validates :email, format: {with: URI::MailTo::EMAIL_REGEXP}
end

class Reviewer < ActiveRecord::Base
  FREQUENCIES = {"immediate" => "As drawings arrive", "daily" => "Daily summary", "weekly" => "Weekly summary"}.freeze

  belongs_to :studio
  has_many :reviews
  validates :name, presence: true, length: {maximum: 80}
  validates :frequency, inclusion: {in: FREQUENCIES.keys}
  validates :email_updates, inclusion: {in: [true, false]}
end

class Review < ActiveRecord::Base
  STATUSES = {"pending" => "Pending", "changes" => "Changes requested", "approved" => "Approved"}.freeze

  belongs_to :reviewer
  validates :status, inclusion: {in: STATUSES.keys}
  scope :active, -> { where(archived_at: nil) }
end

studio = Studio.create!(name: "Fernhill & Loe Workshop", email: "drawings@fernhill.example")
noor = studio.reviewers.create!(name: "Noor Haddad", frequency: "daily")
priya = studio.reviewers.create!(name: "Priya Raman", frequency: "immediate")
marek = studio.reviewers.create!(name: "Marek Zielinski", frequency: "weekly", email_updates: false)
[
  ["A-101", "Ground floor plan", "West studio", "C", "pending", noor,
   "Check the clear width between the print bench and the courtyard doors."],
  ["A-203", "Stair core section", "Garden court", "B", "changes", priya,
   "Move the handrail return clear of the landing door swing."],
  ["A-401", "Roof lantern detail", "Glass pavilion", "D", "approved", marek,
   "The revised flashing now clears the glazing bar fixings."],
  ["A-304", "Courtyard elevation", "Garden court", "A", "pending", priya,
   "Confirm the brick courses align with the sill of the east window."],
  ["A-502", "Entrance canopy and recessed drainage channel at the accessible threshold", "Glass pavilion", "C", "changes", noor,
   "Show the outlet below the grating and dimension the fall away from the door."],
  ["A-602", "Joinery schedule", "West studio", "B", "approved", noor,
   "The oak finish matches the signed sample in the workshop."],
  ["A-405", "North window jamb", "West studio", "B", "pending", marek,
   "Compare the insulation return with the latest thermal study."]
].each do |number, title, project, revision, status, reviewer, note|
  reviewer.reviews.create!(number:, title:, project:, revision:, status:, note:)
end

class ReviewsController < ReadinessController
  protect_from_forgery with: :exception
  layout "review"
  before_action :load_queue

  def default_url_options = params[:theme] == "dark" ? {theme: "dark"} : {}

  def index; end
  def settings; end

  def update_studio
    raise ActiveRecord::RecordNotFound unless @studio.to_param == params[:id]

    if @studio.update(params.expect(studio: %i[name email]))
      redirect_to settings_path(@context), status: :see_other, notice: "Studio saved"
    else
      render :settings, formats: :html, status: :unprocessable_content
    end
  end

  def update_reviewer
    raise ActiveRecord::RecordNotFound unless @reviewer.to_param == params[:id]

    save_reviewer(:settings, settings_path(@context))
  end

  def edit; end

  def update
    save_reviewer(:edit, root_path(@context))
  end

  def confirm
    @target = @studio.reviews.active.find(params[:id])
  end

  def archive
    target = @studio.reviews.active.find(params[:id])
    target.update!(archived_at: Time.current)
    destination = target == @review ? @context.except(:selected) : @context
    redirect_to root_path(destination), status: :see_other, notice: "Archived #{target.number}"
  end

  private

  # Only carry a known filter and a visible drawing back to a named local route.
  # The routed editor uses its drawing ID, never a fallback or a submitted reviewer ID.
  def load_queue
    @studio = Studio.first!
    @status = Review::STATUSES.key?(params[:status]) ? params[:status] : "all"
    scope = @studio.reviews.active.includes(:reviewer).order(:id)
    scope = scope.where(status: @status) unless @status == "all"
    @reviews = scope.to_a
    @review = if action_name.in?(%w[edit update])
      @reviews.find { |review| review.to_param == params[:id] } || raise(ActiveRecord::RecordNotFound)
    else
      @reviews.find { |review| review.to_param == params[:selected] } || @reviews.first
    end
    @reviewer = @review&.reviewer || @studio.reviewers.first!
    @context = {status: @status, selected: @review&.id}.compact
  end

  def save_reviewer(template, destination)
    if @reviewer.update(params.expect(reviewer: %i[name frequency email_updates]))
      redirect_to destination, status: :see_other, notice: "Reviewer saved"
    else
      render template, formats: :html, status: :unprocessable_content
    end
  end
end

Rails.application.routes.draw do
  root "reviews#index"
  get "/settings", to: "reviews#settings", as: :settings
  patch "/studios/:id", to: "reviews#update_studio", as: :studio
  patch "/reviewers/:id", to: "reviews#update_reviewer", as: :reviewer
  get "/reviews/:id/reviewer", to: "reviews#edit", as: :reviewer_sheet
  patch "/reviews/:id/reviewer", to: "reviews#update"
  get "/reviews/:id/archive", to: "reviews#confirm", as: :archive_review
  post "/reviews/:id/archive", to: "reviews#archive"
end
