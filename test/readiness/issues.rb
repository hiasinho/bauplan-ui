# frozen_string_literal: true

# West studio site issues: one shared queue, worked oldest first by several people.
ActiveRecord::Schema.define do
  create_table :areas do |t|
    t.string :name, null: false
  end
  create_table :issues do |t|
    t.string :title, :location, :assignee_name, :assignee_email, :priority, null: false
    t.text :note, null: false
    t.json :area_ids, null: false, default: []
    t.datetime :resolved_at
    t.integer :lock_version, null: false, default: 0
  end
end

class Area < ActiveRecord::Base
end

I18n.backend.store_translations(:en, activerecord: {attributes: {issue: {area_ids: "Areas"}}})

class Issue < ActiveRecord::Base
  PRIORITIES = %w[Routine Urgent].freeze

  # A plain attribute, not an association: assigning has_many IDs to a saved record writes at once,
  # so a review would persist its draft.
  normalizes :area_ids, with: ->(ids) { ids.compact_blank.map { |id| Integer(id, 10, exception: false) || id }.uniq }
  normalizes :note, with: ->(note) { note.gsub("\r\n", "\n").strip }

  validates :note, presence: true, length: {maximum: 1000}
  validates :priority, inclusion: {in: PRIORITIES, message: "must be Routine or Urgent"}
  validate :known_areas

  scope :queue, -> { where(resolved_at: nil).order(:id) }

  def areas = Area.where(id: area_ids).order(:id)
  def resolved? = resolved_at.present?

  # Raises StaleObjectError if someone else resolved the issue after it was loaded.
  def resolve
    return false unless valid?

    self.resolved_at = Time.current
    save
  end

  # The queue as it is now: the following open issue, else the oldest one left.
  def next_open = Issue.queue.where(id: (id + 1)..).first || Issue.queue.first

  private

  def known_areas
    if area_ids.empty?
      errors.add(:area_ids, "must include at least one area")
    elsif (area_ids - Area.ids).any?
      errors.add(:area_ids, "must be areas from the list")
    end
  end
end

print_room, courtyard, stair, store, roof = [
  "Print room", "Courtyard", "North stair", "Material store", "Roof terrace"
].map { |name| Area.create!(name: name) }

noor = {assignee_name: "Noor Haddad", assignee_email: "noor@fernhill.example"}
priya = {assignee_name: "Priya Raman", assignee_email: "priya@fernhill.example"}
long = {assignee_name: "Bartholomew Okonkwo-Villanueva de la Cruz",
        assignee_email: "bartholomew.okonkwo-villanueva.site-coordination.weststudio@fernhill-and-loe-workshop.example"}
[
  ["Water below the courtyard door", "Ground floor, east threshold", "Urgent", noor, [courtyard, print_room],
   "Water reaches the print bench after heavy rain. The drainage channel was cleared on Monday."],
  ["Loose handrail bracket", "North stair, second landing", "Urgent", priya, [stair],
   "The lower bracket moves under load. Two fixings are missing."],
  ["Extractor fan trips the circuit", "Print room, bench 3", "Routine", noor, [print_room],
   "Reset twice this week.\nThe electrician asked for the time of each trip.", "2026-11-30 15:20"],
  ["Temporary hoarding blocks the accessible route between the courtyard gate and the material store",
   "Courtyard, along the full length of the west boundary wall", "Routine", long, [courtyard, store],
   "Keep a clear width of 1200 mm while the hoarding is in place."],
  ["Cracked rooflight pane", "Roof terrace, bay 4", "Urgent", priya, [roof],
   "Taped from inside. The replacement pane is on order."],
  ["Store door does not latch", "Material store, rear door", "Routine", long, [],
   "The door swings open in wind. No area has been assigned yet."],
  ["Missing stair nosing", "North stair, ground floor", "Routine", noor, [stair],
   "Replaced with the oak nosing from the sample set.", "2026-12-04 09:45"],
  ["Paint on the courtyard paving", "Courtyard, beside the bicycle stand", "Routine", priya, [courtyard],
   "Try the mild cleaner on one slab first."]
].each do |title, location, priority, assignee, areas, note, resolved_at|
  # The unassigned issue is valid in the queue but cannot be resolved until an area is chosen.
  Issue.new(title:, location:, priority:, note:, resolved_at:, area_ids: areas.map(&:id), **assignee).save!(validate: false)
end

class IssuesController < ReadinessController
  protect_from_forgery with: :exception
  layout nil # layouts/issues if it exists, otherwise the shared application layout
  before_action :load_issue, except: :index

  def default_url_options = params[:theme] == "dark" ? {theme: "dark"} : {}

  def index
    @issues = Issue.queue
  end

  # A review leaves /issues/:id in the address bar, so opening that URL returns to the editor.
  def show = redirect_to(edit_issue_path(@issue))

  def edit
    return unless @issue.resolved?

    # Someone may have resolved this issue between our redirect and this request.
    flash.keep(:notice)
    redirect_to root_path, status: :see_other, alert: "#{@issue.title} is already resolved"
  end

  def update
    # No checked areas means no area_ids parameter at all.
    @issue.assign_attributes({area_ids: []}.merge(params.expect(issue: [:note, :priority, area_ids: []])))
    return conflict if @issue.resolved?

    case params[:intent]
    when "back" then render_step :edit
    when "resolve", "confirm" then @issue.resolve ? advance : reject
    else @issue.valid? ? render_step(:review) : reject # only an explicit intent may write
    end
  rescue ActiveRecord::StaleObjectError
    conflict
  end

  private

  def load_issue
    @issue = Issue.find(params[:id])
    @areas = Area.order(:id)
  end

  def advance
    following = @issue.next_open
    redirect_to following ? edit_issue_path(following) : root_path,
      status: :see_other, notice: "Resolved: #{@issue.title}"
  end

  def reject = render_step(:edit, :unprocessable_content)

  # @issue keeps the rejected draft, @resolved is what the other person saved.
  def conflict
    @resolved = Issue.find(@issue.id)
    @next_issue = @issue.next_open
    render_step :conflict, :conflict
  end

  # Turbo asks for a stream first; every step is a full HTML page.
  def render_step(template, status = :ok) = render(template, formats: :html, status: status)
end

Rails.application.routes.draw do
  root "issues#index"
  resources :issues, only: %i[show edit update]
end
