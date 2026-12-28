# All roster-changing requests take the SQLite writer lock before checking
# ownership, offer status or overlaps. This works across Puma threads/processes.
class CoverExchange
  class Rejected < StandardError
    attr_reader :status

    def initialize(message, status)
      super(message)
      @status = status
    end
  end

  def initialize(staffer)
    @staffer = staffer
  end

  def post(offer)
    locked do
      shift = @staffer.shifts.find(offer.shift_id)
      reject("This shift has already started.") unless shift.upcoming?
      reject("You already have an open offer for this shift.") if shift.open_offer
      offer.offered_by = @staffer
      offer.save!
    end
  end

  def claim(offer_id)
    locked do
      offer = Offer.find(offer_id)
      reject("You can’t claim your own offer.", 403) if offer.offered_by_id == @staffer.id
      shift = offer.shift
      require_open!(offer, shift)
      if (conflict = shift.conflict_for(@staffer))
        reject("That time overlaps with your assignment for #{conflict.programme}. Your rota hasn’t changed.")
      end

      shift.update!(staffer: @staffer)
      close(offer, "claimed", @staffer)
      offer
    end
  end

  def withdraw(offer_id)
    locked do
      offer = Offer.where(offered_by: @staffer).find(offer_id)
      require_open!(offer, offer.shift)
      close(offer, "withdrawn")
      offer
    end
  end

  private

  def locked
    RosterGate.transaction do
      RosterGate.connection.execute(<<~SQL)
        INSERT INTO roster_gates (id, revision) VALUES (1, 1)
        ON CONFLICT(id) DO UPDATE SET revision = revision + 1
      SQL
      yield
    end
  rescue ActiveRecord::StatementInvalid => error
    raise unless error.cause.is_a?(SQLite3::BusyException)
    reject("The desk is busy. Nothing was changed; please try again.", 503)
  end

  def require_open!(offer, shift)
    unless offer.open? && shift.staffer_id == offer.offered_by_id
      reject("This offer is no longer open. Check the cover desk for what’s available.")
    end
    reject("This shift has already started.") unless shift.upcoming?
  end

  def close(offer, status, claimant = nil)
    offer.update!(status:, claimed_by: claimant, closed_at: StationClock.now)
  end

  def reject(message, status = 409)
    raise Rejected.new(message, status)
  end
end
