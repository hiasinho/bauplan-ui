# frozen_string_literal: true

# Studio membership: my preferences and the team, on one screen. Fictional data, disposable SQLite.
APP_THEME = {accent: "#2d6a5a", radius: 10, surface: "warm"}.freeze

ActiveRecord::Schema.define do
  create_table(:studios) do |t|
    t.string :name, null: false
    t.integer :seats, null: false
  end
  create_table(:members) do |t|
    t.references :studio, null: false
    t.string :name, :email, :role, null: false
    t.boolean :invited, null: false, default: false
    t.string :timezone, null: false, default: "Europe/Lisbon"
    t.boolean :email_updates, null: false, default: true
    t.string :digest, null: false, default: "daily"
    t.string :digest_day, null: false, default: "monday"
    t.boolean :mentions_only, null: false, default: false
  end
end

class Studio < ActiveRecord::Base
  has_many :members, -> { order(:id) }
end

class Member < ActiveRecord::Base
  ROLES = {"owner" => "Owner", "editor" => "Editor", "viewer" => "Viewer"}.freeze
  TIMEZONES = {
    "America/Los_Angeles" => "Los Angeles", "America/New_York" => "New York", "America/Sao_Paulo" => "São Paulo",
    "Europe/London" => "London", "Europe/Lisbon" => "Lisbon", "Europe/Berlin" => "Berlin",
    "Africa/Nairobi" => "Nairobi", "Asia/Kolkata" => "Kolkata", "Asia/Tokyo" => "Tokyo"
  }.freeze
  DIGESTS = {"immediately" => "As it happens", "daily" => "Once a day", "weekly" => "Once a week"}.freeze
  DAYS = %w[monday tuesday wednesday thursday friday].to_h { |day| [day, day.capitalize] }.freeze

  belongs_to :studio
  normalizes :name, with: ->(name) { name.squish }
  validates :name, presence: true, length: {maximum: 80}
  validates :role, inclusion: {in: ROLES.keys}
  validates :timezone, inclusion: {in: TIMEZONES.keys}
  validates :digest, inclusion: {in: DIGESTS.keys}
  validates :digest_day, inclusion: {in: DAYS.keys}

  def owner? = role == "owner"

  # Owners manage everyone but themselves, so the person acting always remains an owner.
  def manages?(other) = owner? && other != self && other.studio_id == studio_id
end

studio = Studio.create!(name: "Fernhill & Loe Workshop", seats: 8)
[
  {name: "Noor Haddad-Lindqvist", email: "noor@fernhill.example", role: "owner"},
  {name: "Marek Zielinski", email: "marek@fernhill.example", role: "owner"},
  {name: "Bartholomew Okonkwo-Villanueva de la Cruz", email: "bartholomew.okonkwo-villanueva@fernhill.example", role: "editor"},
  {name: "Priya Raman", email: "priya@fernhill.example", role: "editor"},
  {name: "Inês Duarte", email: "ines.duarte+structural-review@consulting-partners.example", role: "viewer", invited: true}
].each { |attributes| studio.members.create!(attributes) }

require_relative "membership/screen"

require_relative "seats"

class StudioController < ReadinessController
  include StudioSeats
  helper MembershipScreen
  helper_method :current_member, :capacity_summary

  private

  # This fixture has no sign-in: a cookie stands in for the session, Noor by default.
  def current_member
    @current_member ||= Member.find_by(id: cookies[:member_id]) || Member.find_by!(email: "noor@fernhill.example")
  end

  def capacity_summary
    studio = current_member.studio
    seat_summary(studio.seats, studio.members.to_a)
  end

  def show_screen(status: :ok)
    render template: "membership/show", status: status
  end
end

class MembershipController < StudioController
  def show = show_screen

  def update
    saved = current_member.update(preferences)
    @save_state = saved ? "saved" : "invalid"
    status = saved ? :ok : :unprocessable_entity
    respond_to do |format|
      format.turbo_stream { render template: "membership/update", status: status }
      format.html do
        saved ? redirect_to("/", notice: "Preferences saved.", status: :see_other) : show_screen(status: status)
      end
    end
  end

  private

  def preferences
    input = params.require(:member)
    allowed = %i[name timezone email_updates]
    # Without enhancement, the inactive fieldsets still submit their values.
    if ActiveModel::Type::Boolean.new.cast(input[:email_updates])
      allowed.concat(%i[digest mentions_only])
      allowed << :digest_day if input[:digest] == "weekly"
    end
    input.permit(*allowed)
  end
end

class MembersController < StudioController
  before_action :authorize

  def update
    if @member.update(role: params[:role].to_s)
      done "#{@member.name} is now #{@member.role == 'viewer' ? 'a viewer' : "an #{@member.role}"}."
    else
      refuse "Choose Owner, Editor or Viewer.", :unprocessable_entity
    end
  end

  def destroy
    @member.destroy!
    done @member.invited? ? "Invitation for #{@member.name} cancelled." : "#{@member.name} was removed from the studio."
  end

  private

  def authorize
    return refuse("Only owners can change the team.", :forbidden) unless current_member.owner?

    @member = current_member.studio.members.find(params[:id])
    return if current_member.manages?(@member)

    refuse "You can’t change your own role or remove yourself. Ask another owner.", :unprocessable_entity
  end

  def done(notice) = redirect_to("/", notice: notice, status: :see_other)

  def refuse(message, status)
    flash.now[:alert] = message
    show_screen(status: status)
  end
end

Rails.application.routes.draw do
  root "membership#show"
  patch "/preferences", to: "membership#update"
  patch "/members/:id", to: "members#update"
  delete "/members/:id", to: "members#destroy"
end
