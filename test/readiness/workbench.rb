# frozen_string_literal: true

# Plan revisions: a team discusses each one and a lead accepts it.
ActiveRecord::Schema.define do
  create_table :reviewers do |t|
    t.string :name, :email, null: false
    t.boolean :active, :lead, null: false, default: false
  end
  create_table :revisions do |t|
    t.string :sheet, :letter, :title, :project, :author_name, null: false
    t.text :summary, null: false
    t.date :submitted_on, null: false
    t.integer :comments_count, null: false, default: 0
    t.datetime :accepted_at
    t.references :accepted_by, foreign_key: {to_table: :reviewers}
  end
  create_table :comments do |t|
    t.references :revision, :reviewer, null: false, foreign_key: true
    t.text :body, null: false
    t.datetime :created_at, null: false
  end
end

class Reviewer < ActiveRecord::Base
  def can_comment? = active?
  def can_accept? = active? && lead?
end

class Revision < ActiveRecord::Base
  STATES = %w[open accepted].freeze

  belongs_to :accepted_by, class_name: "Reviewer", optional: true
  has_many :comments

  scope :in_state, ->(state) { state == "accepted" ? where.not(accepted_at: nil) : where(accepted_at: nil) }
  scope :queue, -> { order(:submitted_on, :id) }

  def code = "#{sheet} revision #{letter}"
  def accepted? = accepted_at.present?

  # The lock reloads first, so a second acceptance cannot replace the first.
  def accept(reviewer)
    with_lock { !accepted? && update!(accepted_at: Time.current, accepted_by: reviewer) }
  end
end

class Comment < ActiveRecord::Base
  belongs_to :revision, counter_cache: true
  belongs_to :reviewer

  normalizes :body, with: ->(body) { body.gsub("\r\n", "\n").strip }
  validates :body, length: {in: 10..1000, too_short: "must be at least %{count} characters",
                            too_long: "must be at most %{count} characters"}
end

noor, priya, bartholomew, tomas = [
  ["Noor Haddad", "noor@fernhill.example", true, true],
  ["Priya Raman", "priya@fernhill.example", true, false],
  ["Bartholomew Okonkwo-Villanueva de la Cruz", "bartholomew@fernhill.example", true, false],
  ["Tomas Lindqvist", "tomas@fernhill.example", false, true] # a former lead
].map { |name, email, active, lead| Reviewer.create!(name:, email:, active:, lead:) }

[
  ["A-201", "C", "Courtyard elevation", "Garden court pavilion", "Ilse Brandt", "2026-11-23",
   "Moves the entrance one bay east and lowers the canopy by 150 mm.",
   [[priya, "The canopy now clears the drainage channel."],
    [noor, "Please show the revised threshold level.\nThe section still has the old one."],
    [bartholomew, "The stone supplier confirmed the shorter lintel, so the opening can stay as drawn."]]],
  ["A-502", "B", "Accessible route between the courtyard gate, the material store and the print room",
   "Fernhill and Loe Workshop extension and courtyard refurbishment",
   "Maximiliane Featherstonehaugh-Oyelaran", "2026-11-26",
   "Widens the route to 1500 mm and replaces the two steps beside the store with a 1:20 ramp.",
   [[bartholomew, "The handrail needs to continue past the last post."]]],
  ["A-310", "A", "North stair section", "Print room", "Ilse Brandt", "2026-12-01",
   "First issue for review.", []],
  ["S-104", "D", "Roof terrace framing", "Garden court pavilion", "Mateo Ruiz", "2026-12-03",
   "Adds a trimmer around the enlarged rooflight.",
   [[tomas, "Check the trimmer against the terrace drain."]]],
  ["A-101", "B", "Ground floor plan", "Print room", "Mateo Ruiz", "2026-11-12",
   "Swaps the store and the wash-up area.",
   [[priya, "The new layout keeps the bench clear."]], "2026-11-18 10:30", noor],
  ["A-601", "A", "Window schedule", "Garden court pavilion", "Ilse Brandt", "2026-11-16",
   "First issue for review.", [], "2026-11-20 15:05", noor]
].each do |sheet, letter, title, project, author_name, submitted_on, summary, comments, accepted_at, accepted_by|
  revision = Revision.create!(sheet:, letter:, title:, project:, author_name:, submitted_on:, summary:, accepted_at:, accepted_by:)
  comments.each_with_index do |(reviewer, body), i|
    Comment.create!(revision:, reviewer:, body:, created_at: revision.submitted_on.in_time_zone + (i + 1).days + 9.hours)
  end
end

class WorkbenchController < ReadinessController
  protect_from_forgery with: :exception
  layout nil # layouts/workbench if it exists, otherwise the shared application layout
  helper_method :current_reviewer
  before_action :require_reviewer, :load_queue
  before_action :load_revision, except: :index

  # Every link, form and redirect keeps the filter unless it names another state.
  def default_url_options = {state: queue_state, theme: ("dark" if params[:theme] == "dark")}.compact

  def index
  end

  def show
  end

  def comment
    @comment.assign_attributes(params.expect(comment: [:body]))
    return refuse("Only active reviewers can comment.") unless current_reviewer.can_comment?
    return render_show(:unprocessable_content) unless @comment.save

    redirect_to revision_path(@revision), status: :see_other, notice: "Comment added"
  end

  def accept
    return refuse("Only an active lead can accept a revision.") unless current_reviewer.can_accept?

    message = @revision.accept(current_reviewer) ? {notice: "Accepted: #{@revision.code}"} : {alert: "#{@revision.code} was already accepted"}
    redirect_to revision_path(@revision), status: :see_other, **message
  end

  private

  def queue_state = Revision::STATES.include?(params[:state]) ? params[:state] : "open"

  # Fixture sign-in. Without the header you are Priya, who can comment but not accept.
  def current_reviewer
    @current_reviewer ||= Reviewer.find_by(email: request.headers["X-West-Studio-Reviewer"] || "priya@fernhill.example")
  end

  def require_reviewer = (head :unauthorized unless current_reviewer)

  def load_queue
    @state = queue_state
    @revisions = Revision.in_state(@state).queue
    @counts = Revision::STATES.index_with { |state| Revision.in_state(state).count }
  end

  # Any revision opens under any filter, so accepting one does not close it.
  def load_revision
    @revision = Revision.find(params[:id])
    @comments = Comment.where(revision: @revision).includes(:reviewer).order(:created_at, :id)
    @comment = Comment.new(revision: @revision, reviewer: current_reviewer)
  end

  def refuse(message)
    flash.now[:alert] = message
    render_show :forbidden
  end

  # Turbo asks for a stream first; every response is a full HTML page.
  def render_show(status) = render(:show, formats: :html, status:)
end

Rails.application.routes.draw do
  root "workbench#index"
  get "/workbench", to: "workbench#index", as: :workbench
  get "/workbench/:id", to: "workbench#show", as: :revision
  post "/workbench/:id/comments", to: "workbench#comment", as: :revision_comments
  post "/workbench/:id/acceptance", to: "workbench#accept", as: :revision_acceptance
  # Without JavaScript a 422 or 403 leaves the form's URL in the address bar.
  get "/workbench/:id/:form", to: "workbench#show", form: /comments|acceptance/
end
